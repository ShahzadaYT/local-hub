# Local Hub design direction (2026-12-12)

- Product: a desktop tool for one person running models on their own GPU. Dense and calm, not a marketing dashboard.
- Shell: left sidebar (`md+`), grouped by task: Run, Connect, Insights. Phones get the top bar and menu. Engine is home.
- Colour: graphite neutrals plus ONE accent, signal green (`--primary`): actions, the active nav item, "running". Amber = prompt can leave the machine. Red = failure.
- Type: Geist for UI, Geist Mono for model names, sizes and addresses. Page title 20px, section 14px semibold, body 14px, meta 12px.
- Shape: `--radius` 6px; panels use borders, not shadows. Lists are rows with dividers, not a grid of cards.
- Standout (one per screen): the engine panel with its GPU memory bar.
- Motion: only the loading spinner and colour transitions; honour reduced motion.
- Components: the existing Base UI / shadcn primitives. No second library.
- 2026-12-12 pass 2: engine status chip in the sidebar footer (every page); "How requests are answered" picker on Engine sets the server default mode; idle-unload select in the engine panel; GGUF models on disk appear in the Playground picker and load when you send.
