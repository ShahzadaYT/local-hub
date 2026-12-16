# Local Hub

One Windows app for local AI models, free cloud models, and an agent that works in your folders.

- **Run models on your PC.** Point it at the folder where your GGUF models already live (Unsloth, LM Studio, anywhere) and press Scan, or download one.
- **Use free cloud models.** One click for models that need no key, or paste a free key from Groq, Gemini and others.
- **Pick who answers.** Local, Cloud, or Fusion (your model answers, a cloud model checks it). Local never sends your prompt off the PC.
- **Give it a job.** The Agent reads a folder, edits files and runs commands there, and asks before every write and every command. Projects, recipes, a scheduler, skills and MCP extensions are built in.
- **Plug other tools into it.** It serves an OpenAI-compatible API on `http://127.0.0.1:31416/v1`.

## Install (Windows)

Download `Local-Hub-Setup` from [Releases](../../releases) and run it. The installer is not code-signed yet, so Windows SmartScreen shows a warning: choose **More info > Run anyway**.

## Status

Early and moving fast. Agent commands ask for approval but are **not sandboxed**: an approved command runs with your user account's rights.

## Build from source

```powershell
npm install
npm run desktop:dist:win
```

Without Windows Developer Mode, pass `-c.win.signAndEditExecutable=false` to electron-builder.

## Credits

Local Hub is a fork of [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) by Tashfeen Ahmed, used under the [MIT License](LICENSE). The router, provider adapters and much of the dashboard come from that project. Its original README is kept in [docs/FREELLMAPI-README.md](docs/FREELLMAPI-README.md).
