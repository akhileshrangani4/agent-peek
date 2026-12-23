// src/adapters/claude-code/parse.ts
import type { RawMessage, ToolCall } from "../../core/types.js";

/**
 * Claude Code transcript format (verified 2026-04-28 against ~/.claude/projects/*\/*.jsonl):
 *   One JSON object per line.
 *   Top-level type is "user" | "assistant" (other meta types may appear; we treat them
 *   as "system" for normalization).
 *   Tool calls live inside an ASSISTANT record's `message.content[]` as
 *     { type: "tool_use", id, name, input }.
 *   Tool RESULTS appear as a top-level `type: "user"` record whose `message.content`
 *   is an array containing `{ type: "tool_result", tool_use_id, content }` blocks.
 *   The normalized role is detected by content shape, not by the top-level `type`.
 */

export interface RawClaudeRecord {
  type: string;
  sessionId?: string;
  cwd?: string;
  uuid?: string;
  parentUuid?: string | null;
  timestamp?: string;
  message?: {
    role?: string;
    content?: unknown;
    tool_use_id?: string;
    [k: string]: unknown;
  };
  toolUseResult?: unknown;
  [k: string]: unknown;
}

export function parseRecord(rec: RawClaudeRecord): RawMessage {
  // Only `user` and `assistant` records are turns of the conversation. Others can embed
  // whole messages: `api-request-blob` stores a copy of each request, tool calls
  // included, and reading those as turns counted 30,000 calls twice on one machine.
  if (rec.type !== undefined && rec.type !== "user" && rec.type !== "assistant") {
    return { role: "system", raw: rec, timestamp: rec.timestamp };
  }

  const content = rec.message?.content;
  const hasToolResultBlock = Array.isArray(content)
    && content.some((b) => b && typeof b === "object" && (b as { type?: unknown }).type === "tool_result");

  let role: RawMessage["role"];
  if (hasToolResultBlock) role = "tool";
  else if (rec.message?.role === "assistant" || rec.type === "assistant") role = "assistant";
  else if (rec.message?.role === "user" || rec.type === "user") role = "user";
  else role = "system";

  const text = extractText(content);
  const toolCalls = extractToolCalls(content);
  return {
    role,
    text,
    toolCalls: toolCalls.length ? toolCalls : undefined,
    raw: rec,
    timestamp: rec.timestamp,
  };
}

function extractText(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const b of content) {
      if (b && typeof b === "object" && (b as { type?: unknown }).type === "text"
          && typeof (b as { text?: unknown }).text === "string") {
        parts.push((b as { text: string }).text);
      }
    }
    return parts.length ? parts.join("\n") : undefined;
  }
  return undefined;
}

function extractToolCalls(content: unknown): ToolCall[] {
  const out: ToolCall[] = [];
  if (!Array.isArray(content)) return out;
  for (const b of content) {
    if (!b || typeof b !== "object") continue;
    const obj = b as { type?: unknown; name?: unknown; input?: unknown; content?: unknown; id?: unknown; tool_use_id?: unknown; is_error?: unknown };
    if (obj.type === "tool_use") {
      out.push({
        name: typeof obj.name === "string" ? obj.name : "?",
        input: obj.input,
        status: "pending",
        ...(typeof obj.id === "string" ? { id: obj.id } : {}),
      });
    } else if (obj.type === "tool_result") {
      out.push({
        name: "(result)",
        output: obj.content,
        // The harness flags a failed tool call here; keyword-guessing from the output
        // called successful commands failed whenever they printed the word "error".
        status: obj.is_error === true ? "error" : "completed",
        ...(typeof obj.tool_use_id === "string" ? { id: obj.tool_use_id } : {}),
      });
    }
  }
  return out;
}

const REQUEST_COPY = Buffer.from('{"type":"api-request-blob"');
/** Starts both `"tool_use"`, a call, and `"tool_use_id"`, which a result carries. */
const TOOL_USE = Buffer.from('"tool_use');
const RESULT_ID = Buffer.from('_id":"');
const RESULT_FAILED = Buffer.from('"is_error":true');
const COMMAND = Buffer.from("<command-name>");
const QUOTE = 0x22;

/** Stands in for a record the usage index has no use for. Shared: never mutate it. */
const SKIPPED: RawMessage = Object.freeze({ role: "system", raw: undefined });

/**
 * Finds one marker across a buffer in a single forward pass. The returned function gives
 * the first hit at or after `from`, and only searches again once `from` has passed it.
 */
function finder(buf: Buffer, marker: Buffer): (from: number) => number {
  let hit = -1;
  return (from) => {
    if (hit < from) {
      const found = buf.indexOf(marker, from);
      hit = found === -1 ? Infinity : found;
    }
    return hit;
  };
}

/**
 * `parseJsonlSlice` + `parseRecord` for the usage index: one message per record, but
 * JSON.parse runs only on lines that can hold an invocation or a failed result.
 *
 * Most of a transcript is prose, request copies and tool output, and parsing those was
 * most of a cold scan. A successful result only has to say which call it answers, so its
 * id is read straight from the bytes. Quotes inside a JSON string are escaped, so an
 * unescaped marker is always real structure.
 */
export function parseInvocations(buf: Buffer): { messages: RawMessage[]; nextOffset: number } {
  const messages: RawMessage[] = [];
  const toolUse = finder(buf, TOOL_USE);
  const failed = finder(buf, RESULT_FAILED);
  const command = finder(buf, COMMAND);
  let i = 0;
  while (i < buf.length) {
    const nl = buf.indexOf(0x0a, i);
    if (nl === -1) break;
    const start = i;
    i = nl + 1;
    if (nl === start) continue;
    if (startsWith(buf, REQUEST_COPY, start)) { messages.push(SKIPPED); continue; }

    let parse = command(start) < nl;
    const answered: string[] = [];
    for (let at = toolUse(start); at < nl && !parse; at = toolUse(at + 1)) {
      const end = at + TOOL_USE.length;
      if (buf[end] === QUOTE) parse = true;
      else if (startsWith(buf, RESULT_ID, end)) {
        const id = end + RESULT_ID.length;
        answered.push(buf.toString("latin1", id, buf.indexOf(QUOTE, id)));
      }
    }
    if (answered.length > 0 && failed(start) < nl) parse = true;

    if (parse) {
      try {
        messages.push(parseRecord(JSON.parse(buf.toString("utf8", start, nl))));
      } catch { /* parseJsonlSlice drops a malformed line too */ }
    } else if (answered.length > 0) {
      messages.push({
        role: "tool",
        raw: undefined,
        toolCalls: answered.map((id) => ({ name: "(result)", id, status: "completed" })),
      });
    } else {
      messages.push(SKIPPED);
    }
  }
  return { messages, nextOffset: i };
}

function startsWith(buf: Buffer, prefix: Buffer, at: number): boolean {
  const end = at + prefix.length;
  return end <= buf.length && buf.compare(prefix, 0, prefix.length, at, end) === 0;
}

/**
 * Parse a JSONL byte buffer starting at byteOffset, returning parsed records
 * and the byte offset of the last complete line + newline.
 * Lines that fail JSON.parse are skipped (counted in `skipped`).
 * Trailing partial line (no \n) is NOT consumed: nextOffset stops at last \n.
 */
export function parseJsonlSlice(buf: Buffer, fromOffset: number): {
  records: RawClaudeRecord[];
  nextOffset: number;
  skipped: number;
} {
  const records: RawClaudeRecord[] = [];
  let i = fromOffset;
  let skipped = 0;
  let lastNewline = fromOffset;
  while (i < buf.length) {
    const nl = buf.indexOf(0x0a, i);
    if (nl === -1) break;
    const line = buf.subarray(i, nl).toString("utf8").trim();
    if (line.length > 0) {
      try {
        records.push(JSON.parse(line));
      } catch {
        skipped++;
      }
    }
    i = nl + 1;
    lastNewline = i;
  }
  return { records, nextOffset: lastNewline, skipped };
}
