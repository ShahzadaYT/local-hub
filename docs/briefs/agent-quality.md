# Brief: agent work quality, speed and local resource use

Scope: `server/src/services/agent.ts` (the agent loop) and what it calls. Goal: better results from
weak local and free cloud models, fewer model calls, less prompt reprocessing on a 16 GB GPU.

Decision: do not replace the loop with another harness (FreeHand targets frontier models and has no
sandbox; Pi has the same four-tool shape we already have). Improve the existing loop instead.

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

## Phase 2 — Deterministic verification

After the model gives a final answer on a run that changed files, detect the project's check command
(package.json `test`/`typecheck`/`lint`, pytest, cargo test, go test; overridable per folder) and run it
sandboxed like run_command (ask for approval once per run). Feed failing output (clipped) back to the
model and let it fix, up to 2 rounds. Keep the existing model review as a second layer after this.

## Phase 3 — Context: use the compression pipeline and real window size

- Replace `fitMessages`' fixed 48k-char budget with one derived from the routed model's context window
  (see the existing context-window services), leaving room for output.
- Run the agent history through `services/compression/` (dedup, aging, read-lifecycle, relevance,
  jsoncompact) instead of the blind 400-char truncation.
- Keep the prompt prefix stable for llama.cpp's prompt cache: system prompt and tool list byte-identical
  across turns; compact in batches (e.g. when over 85% of budget, compact down to 60%) rather than
  rewriting old messages on every turn.

## Phase 4 — Narrower reads

- `read_file`: optional `offset`/`limit` (lines), returns line numbers, and on large files returns the
  first chunk plus total line count instead of 64 KB.
- `search_files`: results lead to a narrow read (file:line), capped result count with a "more" note.

## Phase 5 — Parallel read-only calls

Allow several read-only calls (list_folder, read_file, search_files, web tools when allowed) in one
turn and run them together. Keep one-at-a-time for calls that need approval. Update the system prompt.

## Phase 6 — Pinned plan

Add a lightweight `update_plan` tool (3–6 items with status). Re-inject the current plan at the end of
the context each turn. Optional mode: cloud model writes the plan (with permission), local model executes steps.

## Phase 7 — Forgiving edits

When `old_text` does not match exactly, try a whitespace-insensitive unique match; if still no match,
return the closest snippet (with line numbers) in the error so the next attempt can succeed.
