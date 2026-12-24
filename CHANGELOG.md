# Changelog

## 0.6.1

`peek usage` counted things that were not invocations. Claude Code now writes
`api-request-blob` records holding undated copies of earlier turns, and each copied call
was indexed again as a call from 1970; tool results were indexed as calls to a tool named
"(result)". On one machine that was 135,000 of 233,000 rows, and the header claimed a
window of 20,795 days. Neither is indexed now, spans ignore undated rows, and opening an
existing index removes the bad rows once. A copy is removed only when the dated call it
repeats is present, so counts from expired transcripts survive. `peek at` no longer shows
the copied turns either.

It is also somewhat faster: with 3.2 GB of transcripts, a first scan went from 6.4s to 5.2s,
and `peek usage` with nothing new from 0.9s to 0.8s. The scan only parses lines that can hold
an invocation, through a new optional `readInvocations` on the adapter contract.

The bundled skill now covers the handoff workflow, the full MCP surface, identity and exit
codes.

## 0.6.0

`--mode handoff` was five regexes over the transcript tail; it now writes the document a
new session needs to continue without re-exploring: goal, current state, decisions and
why, files, open questions, next actions, gotchas, environment. No API key: the whole
transcript is compressed and handed to whichever agent CLI is installed, headless on its
own login, the session's own harness first. Hooks, MCP and session persistence are off for
that child so it cannot recurse into peek or leave a transcript peek would list. `--for`
picks the reader: CLI agents get paths, chat agents (`chatgpt`, `claude-chat`) get code
inlined because they cannot open files. `--out` writes the file, `--local` keeps the old
regex output, and stdout is the document alone so it pipes; the cursor moved to stderr.

Over MCP the caller is already a model, so `peek_session mode=handoff` and the `/handoff`
resource return `material` (prompt plus compressed transcript) instead of spawning anything,
and the calling agent writes the document. `HandoffSnapshot` gained `target`, `document`,
`provider`, `runner` and `material`; the regex fields stay.

The handoff runner resolves past `~/.superset/bin` and `~/.superset-*/bin`. Superset's
codex wrapper, run headless, re-execs itself forever (one `codex exec --help` left about
2,800 bash processes), and a runner that spawned it would do the same to the user's machine.

A fresh agent was handed the CLI blind and asked where it stumbled; these are its findings.
`check` marked every path in a shell command as written when the command wrote anything,
so `node bin/peek.js list > out.json` was a write to `bin/peek.js` and any agent running a
repo script conflicted with itself; shell commands now report only their targets, and
`--ignore-self` (or `--ignore-session <name|id>`) drops the caller's own session and its
subagents. `currentTask` preferred the assistant's last "Let me see..." over the user's ask,
which is what brief, structured, coord and the handoff Goal all showed; the user's actionable
turn comes first now. A raw window of tool-only messages printed a header and nothing else;
it now says how many rows are hidden and names `--tools`. `--since` renumbered new messages
from 1; positions are absolute. Bare `peek` exits 0 with the overview. Errors under `--json`
are a JSON record. `--files-from -` works with a space. `peek list` has a header row, a
`--limit`, a footer that names it, and `name` in every JSON row. `peek help` lists exit
codes, the MCP server, and the difference between list's `status` and at's `activity`.
The `--local` handoff header no longer claims no CLI was found.

A second blind pass found what the first fix missed. The redirect matcher read the `>` in
`=>` as a redirect, so arrow functions quoted in a command became written files and fed
`check`; a target must be a plain path now. `--ignore-self` never matched a claim the same
shell had just made, because the anonymous owner was keyed on a pid that changes with every
invocation; it is keyed on the parent shell, and the conflict line says how to skip your own
claim. `--files-from` splits a spaced line that names no file and warns about paths that are
not on disk, since a typo there passed as "ok". `currentTask` skipped user turns without an
action verb ("ci is failing on this"); the user's words win unless they only hand the turn
back. `raw --tools` shows the command or path and a truncated result instead of a bare tool
name, and an all-tool-only window says "0 shown" with a way out. The `--local` handoff carries
the git branch, the original ask beside the latest, and the last eight shell commands, and
keeps questions out of Next actions.

A third pass ran two reviewers, one of them Codex in a read-only sandbox, which failed every
command with "registry locked, retry" and exit 5 (the usage code). That was a misdiagnosis:
any error acquiring the lock was reported as contention. A held lock is contention; EACCES,
EROFS or a missing directory are `state_unwritable`, exit 6, naming the path and the fix, and
`doctor` now probes the state directory. The same pass showed that no pid is a stable
identity for an agent, whose every shell command is a new shell: the claim owner is your
session (CLAUDE_SESSION_ID, else the session whose cwd is this directory), a claim made with
`--as` records its creator, and `--ignore-self` matches either. A user-role record can be a
task notification or a skill body the harness injected; task inference skips those and
reaches the human turn, and `currentTask` is no longer cut with an ellipsis. A path scraped
from a shell command counts only when it is on disk, which removes import specifiers and
quoted fixtures from touched files. `--last 20` means twenty visible rows. `list` never cuts
the NAME column and validates `--limit`. An exhausted cursor reads "No new messages" instead
of an inverted range. `at .` resolves the current directory. Ambiguous selectors name their
candidates. `skills --json` is one compact record per skill; `--details` restores the
~400k-token inventory it used to be. Open questions must address someone or ask for a
decision, so rhetorical questions and code fragments ending in `?` drop out.

A fourth pass, Claude and Codex again. Two agents reviewing one repo share a cwd, and
picking the newest session as "you" made peek claim files as the other agent; with several
live sessions in a directory and no CLAUDE_SESSION_ID, identity is anonymous and peek says
which sessions it could not choose between. Every tool call read as pending even with its
result in the transcript: results now carry the id of the call they answer and the harness's
error flag, calls settle to completed or error after a read, and a command in a handoff is
failed when its result says so, not when its output contains the word "error". Your own
claim is not a conflict with you: `check` ignores it by default (`--include-self` shows it)
and a repeat claim renews rather than stacks. Handoff decisions and next actions are drawn
from the current ask onward, so finished tasks stop resurfacing as open work; chat-target
handoffs keep 1500 characters per tool result and the prompt states the budget. `skills
--json` defaults to the top rows per segment (`--all` for every skill). `list --files` keeps
every row plain `list` shows. Unknown selectors suggest near matches, a widened `--last`
window says so, and a long briefing's first line is its ask.

`inferTouchedFiles` never saw `file_path` or `notebook_path`, which is what Claude Code's
Read, Edit, Write and NotebookEdit send, so touched-file lists for Claude Code sessions
came only from shell commands. Both keys count now.

## 0.5.1

`node:sqlite` emits an `ExperimentalWarning` on import, and the usage index uses it, so
every command that touched the index printed two lines of Node internals above its own
output. Filtered in the bin shims — that one warning only. Removing the default listener
would have silenced all of them, so the replacement re-prints anything else exactly as
Node would.

`peek help` listed none of the commands this release added and called peek "read-only",
which stopped being true when `skills archive` landed. Commands are grouped now —
sessions, coordination, skills, diagnostics — and the summary says what peek does.

Errors read as a sentence first and a machine record second. They led with
`error: unknown_command`, the least useful line for a person and the most useful for a
script; the slug now sits at the bottom, dim, so both readers get what they need.
Colour goes through the same gate as every report: off when piped, off under NO_COLOR.

## 0.5.0

Skill usage analytics: `peek usage` and `peek skills`, backed by a durable index,
with an MCP surface and a terminal picker.

The features are easy to describe. What makes them trustworthy is a set of findings
about *when a usage number lies*, and those are the substance of this release — a tool
that confidently recommends deleting a skill you rely on is worse than no tool.

### Terminal output

Every static report — `skills`, `usage`, `agents`, `list`, `doctor` — renders through one
module. Status is structure rather than a repeated column: usage segments, agent presence,
session status and adapter readiness each group under a rule, so the shape is visible
without counting rows.

Colour carries meaning and is never the only thing that does: the four coverage states
stay legible in monochrome, in a pipe, and to a reader who has not learned a palette.
No escape codes are emitted off a TTY, `--color` forces them through a pipe for a pager,
`NO_COLOR` is honoured, and every command accepts `--width`. Output fills the terminal
and degrades at 80 columns rather than targeting it.

Sparklines in `skills` and `usage` show the shape of use over time, which is the
keep-or-delete judgement a bare count cannot convey — a skill invoked once in a burst
looks nothing like one invoked steadily. `usage --by day` renders the corpus as a single
shape, since that is the one view where time is the answer rather than a decoration.

### What the numbers cannot tell you, and how peek says so

**Usage history is a rolling window, and its length differs per agent.** Claude Code
deletes session transcripts after 30 days; Codex does not delete at all. On the machine
this was built against that is **33 days of Claude Code beside 334 days of Codex**, so a
single combined figure would badly overstate coverage for the agent whose history is
capped. `peek usage` prints one line per adapter, and a count means "in the observed
window", not "ever". The index is durable precisely so history accumulates from first run
even as its sources expire.

**Three of eight agents cannot be observed at all, and a zero on those is not a zero.**
peek can attribute an invocation to a skill only where it can read transcripts *and* the
invocation names the skill. Where it cannot, it prints **`unknown`**, never `0`, and
excludes the row from bulk actions. A skill is offered for archiving only when *every*
installation is attributable — zero observed where peek can see, plus unknown where it
cannot, sums to unknown.

**Cost is an estimate and an upper bound**, computed from each skill's frontmatter and
charged once per agent that lists it; some hosts list a name without its description.
The basis is printed with the number. Skills carrying `disable-model-invocation` cost
**nothing** on agents that honour it — and can never appear in tool-call data at all, so
a usage tool reading only tool calls reports every one of them as unused.

**peek was blind to 32% of Claude Code transcripts.** Subagent transcripts live in a
sidecar directory beside their parent's and were never scanned. That was not only a usage
gap: **`peek check` and `peek claim` could not see subagents** — the agents most likely
to conflict, since a long-running session fans out to subagents that do the actual
editing. Measured across the corpus, subagents wrote 164 distinct paths and their parents
wrote 6 of them; 158 existed in no other transcript. Conflict detection now sees them.

### Added

- `peek usage` — durable, cross-agent invocation index under `~/.agent-peek/`. Filters
  and groupings for tool, skill, agent, adapter, day, cwd, invocation kind, subagent and
  attribution; every filter is also a grouping. JSON returns an envelope carrying
  coverage and window, never a bare array.
- `peek skills` — inventory across every agent root, segmented by what is actionable, with
  `--interactive` to browse and mark, and `--skill <name>` to see every installation and
  what archiving each would do.
- `peek skills archive` / `restore` — per installation, dry run by default.
- `peek agents` — the agent registry, with user-defined agents via
  `~/.agent-peek/agents.json`.
- MCP tools for usage, skills, agents and archive planning. Read-only.
- Subagent session discovery, hidden from `peek list` by default behind
  `--include-subagents`, but included in coordination and the index.
- Codex slash-command extraction.

### Changed

- `peek list` output is unchanged by default despite subagent discovery.
- Display names mark subagent sessions, which share their parent's working directory.

### What this release deliberately does not do

- **Never edits another application's configuration file**, including agent config
  directories and `settings.json`.
- **Never disables a plugin.** Plugin skills are reported for cost and never mutated;
  disabling one stays a `/plugin` action the user takes.
- **Never mutates through MCP.** The MCP surface is read-only, including archive
  *planning*, which describes and does not act.
- **Never archives without an explicit confirm.** Every destructive path is a dry run
  until `--yes`, and names each installation it would touch and each it would skip.

## 0.4.0 and earlier

See the git history.
