# Tandemind

*Your PC and the cloud, thinking together. (Formerly Local Hub.)*

A free desktop app for running AI on your own PC, with free cloud models as backup and an agent that asks before it does anything.

- **Chat** with a model on your PC or a free cloud model. One click to start, no account.
- **Run models locally.** It finds the GGUF models you already have, or downloads one that fits your graphics card, and picks the settings.
- **Give the agent a job.** Point it at a folder. It asks before every change, commands run sandboxed, and it asks before your files go to a cloud model.
- **Use it from your other apps.** Cursor, Cline, OpenCode, Claude Code and anything else that speaks the OpenAI or Anthropic API: one address, one key.

## Install (Windows 10 or 11)

1. Download `Tandemind-Setup-*.exe` from [Releases](../../releases/latest).
2. Run it. Windows may show "Windows protected your PC" because the installer is not signed yet: click **More info**, then **Run anyway**.
3. Open **Chat** and click **Use free cloud models**, or open **Models** to run one on your PC.

## What you need

| | |
|---|---|
| Free cloud models only | Any Windows PC with an internet connection |
| Small local models (2B to 9B) | 8 GB RAM; a graphics card helps |
| Large local models (27B to 35B) | 16 GB graphics memory and 32 GB RAM recommended |

It is developed and tested on an NVIDIA RTX 4080 Super. Other cards and CPU-only PCs have had much less testing; reports are welcome.

## Privacy

- Models on your PC run on your PC. Choose **Private** and nothing is sent anywhere.
- **Free cloud models can log what you send them.** Don't paste anything private into them.
- The agent asks before anything it has read in your folder goes to a cloud model.
- The agent's web search uses parallel.ai. You can switch it off under Options.
- There is no telemetry.

## If something doesn't work

Open the `...` menu > **Settings** > **Copy problem report**, and paste it into an [issue](../../issues) with a line about what you did.

## Building it

```sh
npm install
npm run dev                      # dashboard + server
cd desktop && npm run dist:localhub   # Windows installer
```

## Credits

Tandemind is built on [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) by Tash Ahmed (MIT), and runs models with [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT). See [LICENSE](LICENSE).
