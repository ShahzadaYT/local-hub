# Brief: agent work quality, speed and local resource use

Scope: `server/src/services/agent.ts` (the agent loop), `engine.ts`, `agent-store.ts` and what they call.
Goal: better results from weak local and free cloud models, fewer model calls, less prompt reprocessing
and steady memory use on a 16 GB GPU.

Decision: do not replace the loop with another harness (FreeHand targets frontier models and has no
sandbox; Pi has the same four-tool shape we already have). Improve the existing loop, borrowing ideas
(not dependencies) from Aider, Cline/Roo Code, llama-swap, OpenHands, LiteLLM and FreeHand.

Rules for every phase:
- One phase = one branch = one PR into `main`. Follow CONTRIBUTING.md: tests included, `npm test` green, lint clean.
- Keep the approval model unchanged: write_file, edit_file, run_command and ext_ tools still ask first.
- Keep Private mode guarantees unchanged: nothing read on the PC goes to a cloud model without permission.
- Do not start the next phase until the previous PR has been reviewed and merged by the owner.
- In each PR description, report the benchmark numbers before and after (from phase 1 onwards).

## Phase 1 — Agent benchmark (do this first)

`bench/gate.mjs` only grades single-answer arithmetic prompts. Add `bench/agent.mjs`:
- 15–20 small fixture folders under `bench/agent-tasks/<name>/` each with a `task.md` and a `check`
  script (node) that exits 0 on success. Mix: find-and-fix a bug so a test passes, rename across files,
  add a function plus test, read a config and answer, edit a multi-file project, a task needing search first.
- Runner copies each fixture to a temp folder, starts an agent run through the existing agent API
  with auto-approval for the bench only (a bench-only flag; never reachable from the UI), waits, runs `check`.
- Records per task: pass/fail, model calls, tool calls, failed tool calls, prompt/completion tokens if
  available, wall time. Writes JSON and prints a summary table. Same usage style as gate.mjs (HUB_URL, HUB_KEY).
- Unit-test the runner's grading and summary logic.

## Phase 2 — Engine supervision and preload (idea from llama-swap)

- If llama.cpp exits after it was ready (driver reset, VRAM taken by another app), restart it up to 2 times
  with backoff and the same settings, re-enable its endpoint, and let the waiting agent step retry.
  Today only an out-of-memory failure during loading is retried (`engine.ts` `proc.on('exit')`).
- Check free VRAM between agent steps; below a configurable reserve, pause the run with a clear message
  instead of failing mid-step.
- Preload the agent profile (context and settings from `recommendSettings(..., 'agent')`) when the Agents
  page opens or a folder is picked, so a run never starts with a reload.
- Fix: the abort listener added in `ask()` for each approval is never removed; remove it once answered.

## Phase 3 — Real checks and checkpoints (ideas from Cline / Roo Code)

- Checkpoints: keep a hidden git repository per working folder, outside the project's own `.git`
  (Cline and Roo Code call this a shadow repo), and commit the folder after every approved edit and
  every `run_command`. This fixes Undo, which today only covers `write_file`/`edit_file`.
  Offer "restore files" and "restore conversation" separately. Respect `.gitignore`; skip huge or binary trees.
- Verification: after a run that changed files, detect the project's check command (package.json
  `test`/`typecheck`/`lint`, pytest, cargo test, go test; overridable per folder), run it sandboxed like
  run_command (approval once per run), feed failing lines (clipped) back, and let the model fix, up to 2 rounds.
  Keep the existing model review as a second layer after the checks.

## Phase 4 — Context (ideas from JetBrains/OpenHands research and Aider)

- Bug: `fitMessages` counts only `content`; tool-call arguments (`write_file` content up to 1 MB) are never
  counted or shortened. Count them, and replace old ones with a short note ("[120 lines written to x.ts]").
- Budget about 70% of the loaded model's context in tokens (llama.cpp tokenize, or ~3.5 chars/token),
  instead of a fixed 48,000 characters.
- Mask old tool output first (cheap, keeps the cache prefix); summarise only when a unit ends.
  Use `services/compression/` engines where they fit.
- Keep the prompt prefix stable for llama.cpp's prompt cache: system prompt and tool list byte-identical
  across turns; compact in batches (over ~85% of budget, cut to ~60%), never on every turn.
- Repo map (Aider): parse the folder with tree-sitter (web-tree-sitter in Node), rank files and symbols by
  references (PageRank), render a map sized to a token budget, cache by file mtime, refresh after edits.

## Phase 5 — Narrower reads and edits weak models can make

- `read_file`: optional `offset`/`limit` (lines), returns line numbers; large files return the first chunk
  plus the total line count instead of 64 KB.
- `search_files`: file:line results, capped count with a "more" note.
- `edit_file`: when `old_text` misses, try a whitespace-insensitive unique match; on failure return the
  closest snippet with line numbers.
- Whole-block edit (Aider's whole/editor formats): a `replace_block` tool that rewrites one function or a
  line range, for small models that cannot reproduce `old_text` exactly.

## Phase 6 — Parallel read-only calls

Allow several read-only calls (list_folder, read_file, search_files, web tools when allowed) in one
turn and run them together. Keep one-at-a-time for calls that need approval. Update the system prompt.

## Phase 7 — Planner and units (Aider architect/editor split)

- `update_plan` tool and a plan pinned at the end of context each turn.
- Planner (free cloud with permission, or the local model with thinking on in Private) writes units, each
  with an acceptance check. The local model executes one unit at a time with a fresh, small context.
- Escalate one failing unit to the cloud for a hint (only the failing check output and relevant lines),
  instead of `cloudTakeover` of the whole run.
- Budget line (FreeHand's meter): each step tells the model "step N of M, K tokens left for this unit".

## Phase 8 — Streaming and stream recovery (idea from LiteLLM)

- Agent model calls stream (`hubChat` uses `stream: false` today); progress goes to the panel over a
  server-sent events endpoint that replaces the 700 ms full-run polling.
- If a stream fails after its first tokens, retry that step on the next model instead of failing it.
  Check first how much of this `fallback-loop.ts` already covers.
