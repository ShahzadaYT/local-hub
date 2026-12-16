import type { FreeFeed } from './free-providers.js';

// Bundled list of free cloud providers, from the open Free-LLM catalog (MIT, github.com/nejib1/Free-LLM).
// Regenerate with: npx tsx src/scripts/update-free-providers-snapshot.ts
export const FREE_PROVIDERS_SNAPSHOT: FreeFeed = {
 "generatedAt": "2026-12-15T03:51:59+01:00",
 "source": "https://free-llm.com",
 "providers": [
  {
   "slug": "aethercomputee",
   "name": "AetherComputee",
   "website": "https://aethercomputee.com/",
   "keyUrl": "https://aethercomputee.com/",
   "baseUrl": "https://api.aethercomputee.com/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "30 RPM, 20-30 concurrent requests",
   "dailyLimit": "5M tokens per day (claimed manually in the console); claude-fable-5.2 limited to 20 requests/day",
   "verified": true,
   "models": [
    {
     "id": "deepseek-v4.1-flash",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": 200000,
     "vision": false
    },
    {
     "id": "glm-5.3-flash",
     "name": "GLM 5.3 Flash",
     "contextTokens": 200000,
     "vision": false
    },
    {
     "id": "mimo-2.6-flash",
     "name": "MiMo 2.6 Flash",
     "contextTokens": 200000,
     "vision": false
    },
    {
     "id": "gpt-6-luna",
     "name": "GPT-6 Luna",
     "contextTokens": 200000,
     "vision": false
    },
    {
     "id": "claude-fable-5.2",
     "name": "Claude Fable 5.2",
     "contextTokens": 200000,
     "vision": false
    }
   ]
  },
  {
   "slug": "agnes-ai",
   "name": "Agnes AI",
   "website": "https://agnes-ai.com",
   "keyUrl": "https://agnes-ai.com",
   "baseUrl": "https://apihub.agnes-ai.com/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "About 30 RPM per account (video 2 RPM), per third-party listings",
   "dailyLimit": "Not published",
   "verified": false,
   "models": [
    {
     "id": "agnes-3.0-flash",
     "name": "Agnes 3.0 Flash",
     "contextTokens": 512000,
     "vision": false
    },
    {
     "id": "agnes-2.5-flash",
     "name": "Agnes 2.5 Flash",
     "contextTokens": 512000,
     "vision": false
    }
   ]
  },
  {
   "slug": "ai-horde",
   "name": "AI Horde (OpenAI-compatible front)",
   "website": "https://aihorde.net",
   "keyUrl": "https://aihorde.net",
   "baseUrl": "https://oai.aihorde.net/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "Queue-based; anonymous requests have the lowest priority, registered users earn kudos for priority",
   "dailyLimit": "No fixed cap (volunteer capacity)",
   "verified": true,
   "models": [
    {
     "id": "koboldcpp/Qwen3-4B",
     "name": "Qwen3 4B",
     "contextTokens": 8000,
     "vision": false
    },
    {
     "id": "koboldcpp/Llama-3.2-1B-Instruct",
     "name": "Llama 3.2 1B Instruct",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "koboldcpp/L3-8B-Stheno-v3.2",
     "name": "L3 8B Stheno v3.2",
     "contextTokens": 8000,
     "vision": false
    },
    {
     "id": "koboldcpp/Rocinante-XL-16B-v1",
     "name": "Rocinante XL 16B",
     "contextTokens": 16000,
     "vision": false
    }
   ]
  },
  {
   "slug": "aihubmix",
   "name": "AIHubMix (free models)",
   "website": "https://aihubmix.com",
   "keyUrl": "https://aihubmix.com",
   "baseUrl": "https://aihubmix.com/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "5 RPM per account on most *-free routes",
   "dailyLimit": "100 requests/day and 1M tokens/day per account (500 RPD on some, e.g. glm-4.7-flash-free, coding-minimax-m3-free)",
   "verified": true,
   "models": [
    {
     "id": "coding-glm-5.3-free",
     "name": "Coding GLM 5.3 (free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "coding-glm-5.3-flash-free",
     "name": "Coding GLM 5.3 Flash (free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "coding-kimi-k3-free",
     "name": "Coding Kimi K3 (free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "coding-minimax-m3-free",
     "name": "Coding MiniMax M3 (free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "xiaomi-mimo-v2.6-pro-free",
     "name": "Xiaomi MiMo V2.6 Pro (free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nemotron-3-ultra-550b-a55b-free",
     "name": "Nemotron 3 Ultra 550B A55B (free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "gemma-4-31b-it-free",
     "name": "Gemma 4 31B IT (free)",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "glm-4.7-flash-free",
     "name": "GLM 4.7 Flash (free)",
     "contextTokens": 200000,
     "vision": false
    }
   ]
  },
  {
   "slug": "aion-labs",
   "name": "Aion Labs",
   "website": "https://www.aionlabs.ai/pricing/",
   "keyUrl": "https://www.aionlabs.ai/pricing/",
   "baseUrl": "https://api.aionlabs.ai/v1",
   "free": "free",
   "signup": "card",
   "rateLimit": "Not published (daily credit allowance)",
   "dailyLimit": "Daily free credit allowance (amount not published by Aion Labs)",
   "verified": true,
   "models": [
    {
     "id": "aion-labs/aion-2.0",
     "name": "Aion 2.0",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "aion-labs/aion-3.0-mini",
     "name": "Aion 3.0 Mini",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "aion-labs/aion-3.5-mini",
     "name": "Aion 3.5 Mini",
     "contextTokens": 262000,
     "vision": false
    }
   ]
  },
  {
   "slug": "amd-radeon-cloud-china",
   "name": "AMD Radeon Cloud (Token Factory)",
   "website": "https://developer.amd.com.cn/radeon/tokenfactory",
   "keyUrl": "https://developer.amd.com.cn/radeon/tokenfactory",
   "baseUrl": "https://developer.amd.com.cn/radeon/api/v1",
   "free": "free",
   "signup": "phone",
   "rateLimit": "20 RPM per account, 30 RPM per API key, 120 RPM per IP, 8 concurrent requests per key",
   "dailyLimit": "Daily cap in points (pts), per account; resets 00:00 UTC+8",
   "verified": true,
   "models": [
    {
     "id": "GLM-5.3-Flash",
     "name": "GLM-5.3-Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "MiMo-V2.6-Flash",
     "name": "MiMo-V2.6-Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen3.8-Flash-Next",
     "name": "Qwen3.8-Flash-Next",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "DeepSeek-V4.1-Flash",
     "name": "DeepSeek-V4.1-Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "MiniCPM-V-4.7-35B-A3B",
     "name": "MiniCPM-V-4.7-35B-A3B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Gemma-4-31B-IT",
     "name": "Gemma-4-31B-IT",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen3.8-27B",
     "name": "Qwen3.8-27B",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "architect-inference",
   "name": "Architect Inference",
   "website": "https://architect.co/inference/",
   "keyUrl": "https://architect.co/inference/",
   "baseUrl": "https://router.inference.ai.exchange/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "50 requests/day on zero-priced offers, when available (resets 00:00 UTC)",
   "dailyLimit": "50 requests/day on zero-priced offers",
   "verified": true,
   "models": [
    {
     "id": "gpt-oss-120b",
     "name": "GPT OSS 120B",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "deepseek-v4.1-flash",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "qwen3.8-27b",
     "name": "Qwen 3.8 27B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "glm-5.3-flash",
     "name": "GLM 5.3 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "aplomb-1",
     "name": "Aplomb 1",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  },
  {
   "slug": "axforge",
   "name": "AxForge",
   "website": "https://axforge.ai/",
   "keyUrl": "https://axforge.ai/",
   "baseUrl": "https://api.axforge.ai/v1",
   "free": "free",
   "signup": "card",
   "rateLimit": "120 calls/minute per key for each kind of call; 1 concurrent call on free accounts",
   "dailyLimit": "See provider",
   "verified": true,
   "models": [
    {
     "id": "qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "qwen3.8-flash-next",
     "name": "Qwen3.8 Flash Next",
     "contextTokens": 500000,
     "vision": false
    },
    {
     "id": "glm-5.3-flash",
     "name": "GLM-5.3-Flash",
     "contextTokens": 500000,
     "vision": false
    },
    {
     "id": "mimo-v2.6-flash",
     "name": "MiMo-V2.6-Flash",
     "contextTokens": 262000,
     "vision": false
    }
   ]
  },
  {
   "slug": "baichuan",
   "name": "Baichuan AI",
   "website": "https://platform.baichuan-ai.com/",
   "keyUrl": "https://platform.baichuan-ai.com/",
   "baseUrl": "https://api.baichuan-ai.com/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "See provider",
   "dailyLimit": "See provider",
   "verified": true,
   "models": [
    {
     "id": "Baichuan-M3-Plus",
     "name": "Baichuan-M3-Plus",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "Baichuan-M3",
     "name": "Baichuan-M3",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "Baichuan4-Turbo",
     "name": "Baichuan4-Turbo",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "Baichuan4-Air",
     "name": "Baichuan4-Air",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "Baichuan4",
     "name": "Baichuan4",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "Baichuan3-Turbo-128k",
     "name": "Baichuan3-Turbo-128k",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "baseten",
   "name": "Baseten",
   "website": "https://www.baseten.co/",
   "keyUrl": "https://www.baseten.co/",
   "baseUrl": "https://inference.baseten.co/v1",
   "free": "trial",
   "signup": "none",
   "rateLimit": "15 RPM (Basic unverified); 120 RPM (Basic verified); may vary by model",
   "dailyLimit": "See provider",
   "verified": true,
   "models": [
    {
     "id": "zai-org/GLM-5.3",
     "name": "GLM 5.3",
     "contextTokens": 1048000,
     "vision": false
    },
    {
     "id": "zai-org/GLM-5.3-Flash",
     "name": "GLM 5.3 Flash",
     "contextTokens": 1048000,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4.1-Flash",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": 1048000,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4-Pro-0813",
     "name": "DeepSeek V4 Pro 0813",
     "contextTokens": 1048000,
     "vision": false
    },
    {
     "id": "moonshotai/Kimi-K3",
     "name": "Kimi K3",
     "contextTokens": 1048000,
     "vision": false
    },
    {
     "id": "nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B",
     "name": "Nemotron 3 Ultra",
     "contextTokens": 202000,
     "vision": false
    },
    {
     "id": "openai/gpt-oss-120b",
     "name": "GPT OSS 120B",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "bazaarlink",
   "name": "BazaarLink",
   "website": "https://bazaarlink.ai/free",
   "keyUrl": "https://bazaarlink.ai/free",
   "baseUrl": "https://api.bazaarlink.ai/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "10 RPM (20 RPM with any credit), 2 concurrent requests",
   "dailyLimit": "60 weighted units/day (120 with credit), resets 00:00 UTC",
   "verified": true,
   "models": [
    {
     "id": "qwen/qwen3.7-flash:free",
     "name": "Qwen3.7 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-lightning-free:free",
     "name": "Nemotron 3.5 Lightning (free)",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek/deepseek-v4-flash-0731free:free",
     "name": "DeepSeek V4 Flash 0731 (free)",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "stealth/glyph-cluster:free",
     "name": "Glyph Cluster (stealth)",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "bf16",
   "name": "BF16",
   "website": "https://bf16.ai/",
   "keyUrl": "https://bf16.ai/",
   "baseUrl": "https://api.bf16.ai/v1",
   "free": "trial",
   "signup": "none",
   "rateLimit": "180 requests/minute, 3 concurrent requests",
   "dailyLimit": "See provider",
   "verified": true,
   "models": [
    {
     "id": "deepseek/deepseek-v4.1-flash-uncensored",
     "name": "DeepSeek V4.1 Flash (Uncensored)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "deepseek/deepseek-v4.1-flash-uncensored-fast",
     "name": "DeepSeek V4.1 Flash (Uncensored Fast)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "bf16/deepseek-v4.1-flash-1017-exl3-2.5bpw",
     "name": "DeepSeek V4.1 Flash 1017 EXL3 2.5bpw",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "zai-org/glm-5.3-flash-uncensored",
     "name": "GLM-5.3 Flash Vision (Uncensored)",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "zai-org/glm-5.3-uncensored",
     "name": "GLM-5.3 (Uncensored)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "moonshotai/kimi-k3.1-pro-uncensored",
     "name": "Kimi K3.1 Pro (Uncensored)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "qwen/qwen4-35b-a3b-uncensored",
     "name": "Qwen4 35B-A3B (Uncensored)",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  },
  {
   "slug": "cerebras",
   "name": "Cerebras",
   "website": "https://cerebras.ai/inference",
   "keyUrl": "https://cerebras.ai/inference",
   "baseUrl": "https://api.cerebras.ai/v1",
   "free": "trial",
   "signup": "card",
   "rateLimit": "5 RPM, 30K uncached / 90K total TPM, 1M tokens per hour and per day (Free Trial)",
   "dailyLimit": "1M tokens/day",
   "verified": true,
   "models": [
    {
     "id": "gpt-oss-120b",
     "name": "GPT OSS 120B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "qwen-3.8-27b",
     "name": "Qwen 3.8 27B",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "cheapllm",
   "name": "CheapLLM",
   "website": "https://cheapllm.shop/",
   "keyUrl": "https://cheapllm.shop/",
   "baseUrl": "https://cheapllm.shop/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "No per-key RPM/TPM cap; one request at a time per account",
   "dailyLimit": "See provider",
   "verified": true,
   "models": [
    {
     "id": "deepseek-v4.1-flash-1017",
     "name": "DeepSeek V4.1 Flash 1017",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "cloudflare-workers-ai",
   "name": "Cloudflare Workers AI",
   "website": "https://dash.cloudflare.com/",
   "keyUrl": "https://dash.cloudflare.com/",
   "baseUrl": "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "Varies by model",
   "dailyLimit": "10,000 neurons/day",
   "verified": true,
   "models": [
    {
     "id": "@cf/utter-project/eurollm-9b-it",
     "name": "EuroLLM 9B",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "@cf/swiss-ai/apertus-v1.5-8b",
     "name": "Apertus v1.5 8B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "@cf/ibm-granite/granite-4.0-h-micro",
     "name": "Granite 4.0 H Micro",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
     "name": "Gemma SEA-LION v4 27B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "@cf/qwen/qwen2.5-coder-32b-instruct",
     "name": "Qwen2.5 Coder 32B",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "@cf/meta/llama-3.2-11b-vision-instruct",
     "name": "Llama 3.2 11B Vision",
     "contextTokens": 128000,
     "vision": true
    },
    {
     "id": "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
     "name": "Llama 3.3 70B Instruct (fp8 fast)",
     "contextTokens": 24000,
     "vision": false
    },
    {
     "id": "@cf/qwen/qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "@cf/zai-org/glm-4.7-flash",
     "name": "GLM 4.7 Flash",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "@cf/mistralai/mistral-small-3.1-24b-instruct",
     "name": "Mistral Small 3.1 24B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "@cf/google/gemma-4-26b-a4b-it",
     "name": "Gemma 4 26B A4B",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "@cf/meta/llama-4-scout-17b-16e-instruct",
     "name": "Llama 4 Scout 17B",
     "contextTokens": 131000,
     "vision": true
    },
    {
     "id": "@cf/openai/gpt-oss-20b",
     "name": "GPT OSS 20B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "@cf/openai/gpt-oss-120b",
     "name": "GPT OSS 120B",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "cohere",
   "name": "Cohere",
   "website": "https://cohere.com/",
   "keyUrl": "https://cohere.com/",
   "baseUrl": "https://api.cohere.ai/compatibility/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "20 requests/minute",
   "dailyLimit": "1,000 API calls/month (trial key)",
   "verified": true,
   "models": [
    {
     "id": "command-a-03-2025",
     "name": "Command A (111B)",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "command-a-translate-08-2025",
     "name": "Command A Translate",
     "contextTokens": 8000,
     "vision": false
    },
    {
     "id": "command-a-vision-07-2025",
     "name": "Command A Vision",
     "contextTokens": 128000,
     "vision": true
    },
    {
     "id": "north-mini-code-1.0",
     "name": "North Mini Code",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "command-a-reasoning-08-2025",
     "name": "Command A Reasoning",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "command-r-plus-08-2024",
     "name": "Command R+ (08-2024)",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "command-r-08-2024",
     "name": "Command R (08-2024)",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "command-r7b-12-2024",
     "name": "Command R7B (12-2024)",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "command-a-plus-05-2026",
     "name": "Command A+",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "c4ai-aya-expanse-32b",
     "name": "Aya Expanse 32B",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "dahl-inference",
   "name": "Dahl Inference",
   "website": "https://inference.dahl.global/",
   "keyUrl": "https://inference.dahl.global/",
   "baseUrl": "https://inference.dahl.global/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "Not published",
   "dailyLimit": "No daily cap: one-time 100M token promotion",
   "verified": true,
   "models": [
    {
     "id": "zai-org/GLM-5.3-Flash",
     "name": "GLM-5.3 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "MiniMaxAI/MiniMax-M2.7",
     "name": "MiniMax M2.7",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4-Flash-0731",
     "name": "DeepSeek V4 Flash 0731",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "fireworks-ai",
   "name": "Fireworks AI",
   "website": "https://fireworks.ai/",
   "keyUrl": "https://fireworks.ai/",
   "baseUrl": "https://api.fireworks.ai/inference/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "10 RPM (no payment method) / up to 6,000 RPM (with card + credits)",
   "dailyLimit": "Credit-based",
   "verified": true,
   "models": [
    {
     "id": "accounts/fireworks/models/nemotron-lightning-3p5-30b-a3b",
     "name": "Nemotron 3.5 Lightning 30B A3B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "accounts/fireworks/models/minimax-m3",
     "name": "MiniMax M3",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "accounts/fireworks/models/gpt-oss-120b",
     "name": "GPT-OSS 120B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "accounts/fireworks/models/glm-5p3-flash",
     "name": "GLM 5.3 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "accounts/fireworks/models/glm-5p3",
     "name": "GLM 5.3",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "accounts/fireworks/models/deepseek-v4p1-flash",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "accounts/fireworks/models/kimi-k3",
     "name": "Kimi K3",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  },
  {
   "slug": "freeinference",
   "name": "FreeInference",
   "website": "https://freeinference.org",
   "keyUrl": "https://freeinference.org",
   "baseUrl": "https://freeinference.org/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Not published (\"generous quota\"; HTTP 429 when rate-limited)",
   "dailyLimit": "No published daily cap",
   "verified": true,
   "models": [
    {
     "id": "deepseek-v4-flash",
     "name": "DeepSeek V4 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "qwen3.6-35b",
     "name": "Qwen3.6 35B A3B",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "friendli-ai",
   "name": "Friendli AI",
   "website": "https://friendli.ai/",
   "keyUrl": "https://friendli.ai/",
   "baseUrl": "https://inference.friendli.ai/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "Tier 0: adaptive (60 RPM from Tier 1)",
   "dailyLimit": "Credit-based",
   "verified": true,
   "models": [
    {
     "id": "zai-org/GLM-5.1",
     "name": "GLM-5.1",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "google/gemma-4-31B-it",
     "name": "Gemma 4 31B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "zai-org/GLM-5.3-Flash",
     "name": "GLM 5.3 Flash",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  },
  {
   "slug": "gonka-broker",
   "name": "Gonka Broker",
   "website": "https://gonkabroker.com",
   "keyUrl": "https://gonkabroker.com",
   "baseUrl": "https://proxy.gonkabroker.com/v1",
   "free": "free",
   "signup": "phone",
   "rateLimit": "Network limits (see docs.gonkabroker.com Limits & Quotas)",
   "dailyLimit": "Monthly free token grant after SMS verification (does not accumulate)",
   "verified": true,
   "models": [
    {
     "id": "zai-org/GLM-5.3-Flash",
     "name": "GLM-5.3 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4-Flash-0731",
     "name": "DeepSeek V4 Flash 0731",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "MiniMaxAI/MiniMax-M2.7",
     "name": "MiniMax M2.7",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "google-ai-studio",
   "name": "Google AI Studio",
   "website": "https://aistudio.google.com/",
   "keyUrl": "https://aistudio.google.com/",
   "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai",
   "free": "free",
   "signup": "none",
   "rateLimit": "Varies by model (per-model limits are now shown only inside AI Studio)",
   "dailyLimit": "Varies by model (shown in AI Studio). Free: Gemini 4 Hydrogen, Gemini 3.x Flash / Flash-Lite and Gemma 4; Gemini 3.x Pro and the other Gemini 4 models are paid",
   "verified": true,
   "models": [
    {
     "id": "gemini-3.8-flash",
     "name": "Gemini 3.8 Flash",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "gemma-4-26b-a4b-it",
     "name": "Gemma 4 26B A4B IT",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "gemma-4-31b-it",
     "name": "Gemma 4 31B IT",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "gemini-3-flash-preview",
     "name": "Gemini 3 Flash Preview",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "gemini-3.1-flash-lite",
     "name": "Gemini 3.1 Flash-Lite",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "gemini-3.5-flash-lite",
     "name": "Gemini 3.5 Flash-Lite",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "gemini-3.6-flash",
     "name": "Gemini 3.6 Flash",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "gemini-4-hydrogen",
     "name": "Gemini 4 Hydrogen",
     "contextTokens": null,
     "vision": true
    }
   ]
  },
  {
   "slug": "grexlabs",
   "name": "GrexLabs",
   "website": "https://www.grexlabs.in/",
   "keyUrl": "https://www.grexlabs.in/",
   "baseUrl": "https://www.grexlabs.in/api/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "Unlimited (fair use)",
   "dailyLimit": "No daily counter",
   "verified": true,
   "models": [
    {
     "id": "auto:free",
     "name": "Auto (free pick)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3-ultra-550b-a55b:free",
     "name": "NVIDIA Nemotron 3 Ultra 550B A55B",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "deepseek/deepseek-v4:free",
     "name": "DeepSeek V4",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "moonshotai/kimi-k4:free",
     "name": "Moonshot Kimi K4",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "google/gemma-4-31b-it:free",
     "name": "Google Gemma 4 31B IT",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "baidu/ernie-5.5-flash-preview:free",
     "name": "Baidu ERNIE 5.5 Flash Preview",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-super-vl:free",
     "name": "NVIDIA Nemotron 3.5 Super VL",
     "contextTokens": 128000,
     "vision": true
    }
   ]
  },
  {
   "slug": "groq-cloud",
   "name": "Groq",
   "website": "https://console.groq.com/",
   "keyUrl": "https://console.groq.com/",
   "baseUrl": "https://api.groq.com/openai/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "30 RPM; 8K TPM on most chat models (varies by model)",
   "dailyLimit": "1,000 requests/day and 200K tokens/day on gpt-oss / Qwen (varies by model)",
   "verified": true,
   "models": [
    {
     "id": "openai/gpt-oss-120b",
     "name": "GPT-OSS 120B",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "qwen/qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "openai/gpt-oss-20b",
     "name": "GPT-OSS 20B",
     "contextTokens": 131000,
     "vision": false
    }
   ]
  },
  {
   "slug": "hanzo",
   "name": "Hanzo AI",
   "website": "https://hanzo.ai/",
   "keyUrl": "https://hanzo.ai/",
   "baseUrl": "https://api.hanzo.ai/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "See provider",
   "dailyLimit": "50 requests/day (provider's published figure)",
   "verified": true,
   "models": [
    {
     "id": "hanzo/zen",
     "name": "Hanzo Zen",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "zen-coder",
     "name": "Zen Coder",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "zen-vl",
     "name": "Zen VL",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "nvidia/nemotron-3-ultra-550b-a55b",
     "name": "Nemotron 3 Ultra",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-lightning-30b-a3b",
     "name": "Nemotron 3.5 Lightning 30B",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  },
  {
   "slug": "hpc-ai",
   "name": "HPC-AI Model APIs",
   "website": "https://www.hpc-ai.com/model-apis",
   "keyUrl": "https://www.hpc-ai.com/model-apis",
   "baseUrl": "https://api.hpc-ai.com/inference/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "Not published",
   "dailyLimit": "Credit-based",
   "verified": false,
   "models": [
    {
     "id": "moonshotai/kimi-k2.7-code",
     "name": "Kimi K2.7 Code",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "hyperbolic",
   "name": "Hyperbolic",
   "website": "https://app.hyperbolic.xyz/",
   "keyUrl": "https://app.hyperbolic.xyz/",
   "baseUrl": "https://api.hyperbolic.ai/inference/v1",
   "free": "trial",
   "signup": "phone",
   "rateLimit": "300 requests/minute per API key",
   "dailyLimit": "Credit-based",
   "verified": true,
   "models": [
    {
     "id": "deepseek-v4-flash-0731",
     "name": "DeepSeek V4 Flash 0731",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "mimo-v2.6-flash",
     "name": "MiMo V2.6 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "glm-5.3-flash",
     "name": "GLM-5.3 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek-v4.1-flash",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "iflytek-spark",
   "name": "iFlytek Spark Lite",
   "website": "https://www.xfyun.cn/doc/spark/HTTP调用文档.html",
   "keyUrl": "https://www.xfyun.cn/doc/spark/HTTP调用文档.html",
   "baseUrl": "https://spark-api-open.xf-yun.com/v1",
   "free": "free",
   "signup": "phone",
   "rateLimit": "Not published on the HTTP doc",
   "dailyLimit": "Not published (Lite is free)",
   "verified": true,
   "models": [
    {
     "id": "lite",
     "name": "Spark Lite",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "inception-labs",
   "name": "Inception Labs",
   "website": "https://www.inceptionlabs.ai/",
   "keyUrl": "https://www.inceptionlabs.ai/",
   "baseUrl": "https://api.inceptionlabs.ai/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "1,000 RPM, 1M input tokens/min, 100K output tokens/min (Free Tier)",
   "dailyLimit": "No daily cap: one-time 100M token grant",
   "verified": true,
   "models": [
    {
     "id": "mercury-3",
     "name": "Mercury 3",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "mercury-2.5",
     "name": "Mercury 2.5",
     "contextTokens": 260000,
     "vision": false
    },
    {
     "id": "mercury-2",
     "name": "Mercury 2",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "inferbase",
   "name": "Inferbase",
   "website": "https://inferbase.ai",
   "keyUrl": "https://inferbase.ai",
   "baseUrl": "https://api.inferbase.ai/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "100 managed requests per day",
   "dailyLimit": "$0.50 of managed model usage per day; 5,000 requests per month",
   "verified": true,
   "models": [
    {
     "id": "openai-gpt-oss-120b",
     "name": "GPT-OSS 120B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "deepseek-v4-flash",
     "name": "DeepSeek V4 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "qwen3-6-27b",
     "name": "Qwen3.6 27B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "google-gemma-4-31b-it",
     "name": "Gemma 4 31B IT",
     "contextTokens": 256000,
     "vision": false
    }
   ]
  },
  {
   "slug": "inola",
   "name": "Inola",
   "website": "https://inola.ai/",
   "keyUrl": "https://inola.ai/",
   "baseUrl": "https://api.inola.ai/v1/infer",
   "free": "free",
   "signup": "none",
   "rateLimit": "Not specified",
   "dailyLimit": "Not specified",
   "verified": true,
   "models": [
    {
     "id": "decider-mini",
     "name": "Inola Decider Mini",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "inpherio",
   "name": "Inpherio",
   "website": "https://inpherio.co.uk/",
   "keyUrl": "https://inpherio.co.uk/",
   "baseUrl": "https://inpherio.co.uk/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Up to 50 calls/hour per model (each model has its own limit); one free request at a time",
   "dailyLimit": "Up to 100 free calls/day across all free models",
   "verified": true,
   "models": [
    {
     "id": "qwen3.5:2b",
     "name": "Qwen3.5 2B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "qwen3.5:0.8b",
     "name": "Qwen3.5 0.8B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "granite3.3:2b",
     "name": "Granite 3.3 2B",
     "contextTokens": 131000,
     "vision": false
    }
   ]
  },
  {
   "slug": "jina-ai",
   "name": "Jina AI (Embeddings / Reader API)",
   "website": "https://jina.ai/embeddings/",
   "keyUrl": "https://jina.ai/embeddings/",
   "baseUrl": "https://api.jina.ai/v1",
   "free": "trial",
   "signup": "none",
   "rateLimit": "Free key: 100 RPM, 100K TPM (embeddings); IP limit 10,000 req/60s",
   "dailyLimit": "Token-based",
   "verified": false,
   "models": [
    {
     "id": "jina-colbert-v2",
     "name": "Jina ColBERT v2",
     "contextTokens": 8000,
     "vision": false
    }
   ]
  },
  {
   "slug": "kado",
   "name": "Kado",
   "website": "https://kado.so/",
   "keyUrl": "https://kado.so/",
   "baseUrl": "https://api.kado.so/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "60 requests/min and 5 concurrent requests per end user",
   "dailyLimit": "1,000 requests per end user per UTC day (routed to overflow after 200)",
   "verified": true,
   "models": [
    {
     "id": "kado",
     "name": "Kado Standard (DeepSeek-V4.1-Flash-1017)",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "kado-overflow",
     "name": "Kado Overflow (DeepSeek-V4-Flash)",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "kilo-gateway",
   "name": "Kilo AI Gateway",
   "website": "https://kilo.ai/gateway",
   "keyUrl": "https://kilo.ai/gateway",
   "baseUrl": "https://ai-gateway.kilo.ai/api/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "200 requests/hour per IP on free models (anonymous use allowed)",
   "dailyLimit": "Default free models only",
   "verified": true,
   "models": [
    {
     "id": "nvidia/nemotron-3.5-lightning:free",
     "name": "Nemotron 3.5 Lightning",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
     "name": "Nemotron 3 Nano Omni Reasoning",
     "contextTokens": 256000,
     "vision": true
    },
    {
     "id": "reflection/beam-free",
     "name": "Reflection Beam 1.0",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-super-vl:free",
     "name": "Nemotron 3.5 Super VL",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "nvidia/nemotron-3-ultra-550b-a55b:free",
     "name": "Nemotron 3 Ultra 550B A55B",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "kilo-auto/free",
     "name": "Kilo Auto (Free)",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "stealth/glyph-cluster",
     "name": "Glyph Cluster (stealth)",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "baidu/ernie-5.5-flash-preview:free",
     "name": "ERNIE 5.5 Flash Preview",
     "contextTokens": 1020000,
     "vision": false
    },
    {
     "id": "liquid/lfm-3-1.7b:free",
     "name": "LFM3 1.7B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "particle-ai/particle-1:free",
     "name": "Particle-1",
     "contextTokens": 1050000,
     "vision": false
    },
    {
     "id": "recursive/flint-v1.0:free",
     "name": "Recursive Flint v1.0",
     "contextTokens": 262000,
     "vision": false
    }
   ]
  },
  {
   "slug": "kiosapi",
   "name": "Kiosapi.id",
   "website": "https://kiosapi.id/pricing",
   "keyUrl": "https://kiosapi.id/pricing",
   "baseUrl": "https://api.kiosapi.id/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "5 requests/minute (free models)",
   "dailyLimit": "50 requests/day per account shared across free models, reset 07:00 WIB",
   "verified": false,
   "models": [
    {
     "id": "zai/glm-4.7-flash",
     "name": "GLM 4.7 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "google/gemma-4-26b",
     "name": "Gemma 4 26B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "aisingapore/sea-lion-27b",
     "name": "SEA-LION 27B",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "llm-kiwi",
   "name": "LLM.kiwi",
   "website": "https://llm.kiwi/pricing",
   "keyUrl": "https://llm.kiwi/pricing",
   "baseUrl": "https://api.llm.kiwi/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Baseline rate limits (figures not published)",
   "dailyLimit": "Not published",
   "verified": false,
   "models": [
    {
     "id": "auto",
     "name": "Auto router",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "minimax-m3",
     "name": "MiniMax M3",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "nemotron-3-ultra",
     "name": "Nemotron 3 Ultra",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "nemotron-3-super",
     "name": "Nemotron 3 Super",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "minimax-m2.5",
     "name": "MiniMax M2.5",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "llmtr",
   "name": "LLMTR",
   "website": "https://llmtr.com/en/terms",
   "keyUrl": "https://llmtr.com/en/terms",
   "baseUrl": "https://llmtr.com/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Not published; lower allowance in an account's first 24h",
   "dailyLimit": "Per-model daily allowance (e.g. 200K tokens/day on dated previews)",
   "verified": false,
   "models": [
    {
     "id": "nvidia/nemotron-3-ultra-550b-a55b",
     "name": "Nemotron 3 Ultra 550B",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-super-vl-free",
     "name": "Nemotron 3.5 Super VL (free)",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "qwen/qwen3.8-27b-free",
     "name": "Qwen3.8 27B (free)",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "evren/deepseek-v4.1-flash-tr",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": 1050000,
     "vision": false
    },
    {
     "id": "evren/glm-5.3-fp8",
     "name": "GLM-5.3",
     "contextTokens": 512000,
     "vision": false
    },
    {
     "id": "evren/gemma-4-31b",
     "name": "Gemma 4 31B",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "evren/qwen3.8-flash-next",
     "name": "Qwen3.8 Flash Next",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "lgai/k-exaone-2.5",
     "name": "K-EXAONE 2.5",
     "contextTokens": 524000,
     "vision": false
    }
   ]
  },
  {
   "slug": "meganova",
   "name": "MegaNova AI",
   "website": "https://docs.meganova.ai/tiers",
   "keyUrl": "https://docs.meganova.ai/tiers",
   "baseUrl": "https://api.meganova.ai/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Tier 1 (free): 20-200 RPM",
   "dailyLimit": "Tier 1: 50-500 free-model requests/day (varies by model)",
   "verified": true,
   "models": [
    {
     "id": "meganova-ai/manta-pro-1.0",
     "name": "Manta Pro 1.0",
     "contextTokens": 65000,
     "vision": false
    },
    {
     "id": "meganova-ai/manta-flash-1.0",
     "name": "Manta Flash 1.0",
     "contextTokens": 16000,
     "vision": false
    },
    {
     "id": "meganova-ai/manta-mini-1.0",
     "name": "Manta Mini 1.0",
     "contextTokens": 8000,
     "vision": false
    },
    {
     "id": "mistralai/Mistral-Small-3.2-24B-Instruct-2506",
     "name": "Mistral Small 3.2 24B",
     "contextTokens": 8000,
     "vision": false
    },
    {
     "id": "Steelskull/L3.3-MS-Nevoria-70b",
     "name": "L3.3 MS Nevoria 70B",
     "contextTokens": 65000,
     "vision": false
    },
    {
     "id": "Sao10K/L3-70B-Euryale-v2.1",
     "name": "L3 70B Euryale v2.1",
     "contextTokens": 8000,
     "vision": false
    },
    {
     "id": "zai-org/GLM-4.7-Flash",
     "name": "GLM 4.7 Flash (needs $1 top-up per third-party list)",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "Sao10K/L3-8B-Stheno-v3.2",
     "name": "L3 8B Stheno v3.2",
     "contextTokens": 8000,
     "vision": false
    },
    {
     "id": "BruhzWater/Sapphira-L3.3-70b-0.1",
     "name": "Sapphira L3.3 70B",
     "contextTokens": 66000,
     "vision": false
    },
    {
     "id": "FallenMerick/MN-Violet-Lotus-12B",
     "name": "MN Violet Lotus 12B",
     "contextTokens": 66000,
     "vision": false
    }
   ]
  },
  {
   "slug": "mixlayer",
   "name": "Mixlayer",
   "website": "https://docs.mixlayer.com/credits-and-limits",
   "keyUrl": "https://docs.mixlayer.com/credits-and-limits",
   "baseUrl": "https://models.mixlayer.ai/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Per-organization, per-model RPM/TPM (values shown in console only)",
   "dailyLimit": "Not published",
   "verified": false,
   "models": [
    {
     "id": "qwen/qwen3.5-4b-free",
     "name": "Qwen3.5 4B (free)",
     "contextTokens": 131000,
     "vision": false
    }
   ]
  },
  {
   "slug": "moark",
   "name": "Moark (Gitee AI)",
   "website": "https://moark.com/docs/FAQ",
   "keyUrl": "https://moark.com/docs/FAQ",
   "baseUrl": "https://api.moark.com/v1",
   "free": "free",
   "signup": "phone",
   "rateLimit": "Not published",
   "dailyLimit": "100 free calls/day per user (free experience access token)",
   "verified": false,
   "models": [
    {
     "id": "deepseek-v4-flash-0731",
     "name": "DeepSeek V4 Flash 0731",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "GLM-5.3-Flash",
     "name": "GLM 5.3 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "modelscope",
   "name": "ModelScope",
   "website": "https://modelscope.cn",
   "keyUrl": "https://modelscope.cn",
   "baseUrl": "https://api-inference.modelscope.cn/v1",
   "free": "free",
   "signup": "phone",
   "rateLimit": "Concurrency limited dynamically according to platform load",
   "dailyLimit": "Counted in Magicubes: about 0.5, 1 or 2 per call depending on model size",
   "verified": false,
   "models": [
    {
     "id": "Qwen/Qwen3.8-27B",
     "name": "Qwen3.8 27B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "nex-agi/Nex-N2.5-Pro",
     "name": "Nex N2.5 Pro",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "meituan-longcat/LongCat-Flash-Lite",
     "name": "LongCat Flash Lite",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "PaddlePaddle/ERNIE-4.5-300B-A47B-PT",
     "name": "ERNIE 4.5 300B A47B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Shanghai_AI_Laboratory/Intern-S2-Preview",
     "name": "Intern-S2 Preview",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "OpenGVLab/InternVL3_5-241B-A28B",
     "name": "InternVL3.5 241B A28B",
     "contextTokens": null,
     "vision": true
    },
    {
     "id": "ZhipuAI/GLM-4.7-Flash",
     "name": "GLM-4.7 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "stepfun-ai/Step-3.5-Flash",
     "name": "Step 3.5 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen/Qwen3.5-122B-A10B",
     "name": "Qwen3.5 122B A10B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen/Qwen3.5-35B-A3B",
     "name": "Qwen3.5 35B A3B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen/Qwen3.5-27B",
     "name": "Qwen3.5 27B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen/Qwen3.8-Flash-Next",
     "name": "Qwen3.8 Flash Next",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4-Pro-0813",
     "name": "DeepSeek V4 Pro 0813",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4-Flash-0731",
     "name": "DeepSeek V4 Flash 0731",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "stepfun-ai/Step-5-Preview",
     "name": "Step 5 Preview",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4.1-Flash-1017",
     "name": "DeepSeek V4.1 Flash (1017)",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "stepfun-ai/Step-3.7-Flash",
     "name": "Step 3.7 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "MiniMax/MiniMax-M3",
     "name": "MiniMax M3",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "ZhipuAI/GLM-5.2",
     "name": "GLM-5.2",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4.1-Flash",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen/Qwen3.5-397B-A17B",
     "name": "Qwen3.5 397B A17B",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "nlp-cloud",
   "name": "NLP Cloud",
   "website": "https://nlpcloud.com/",
   "keyUrl": "https://nlpcloud.com/",
   "baseUrl": "https://api.nlpcloud.io/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "Variable, very limited throughput; 2 parallel requests",
   "dailyLimit": "See provider",
   "verified": true,
   "models": [
    {
     "id": "gpt-oss-120b",
     "name": "GPT-OSS 120B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "finetuned-llama-3-70b",
     "name": "Fine-tuned LLaMA 3.3 70B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "chatdolphin",
     "name": "ChatDolphin",
     "contextTokens": 8000,
     "vision": false
    }
   ]
  },
  {
   "slug": "nous-portal",
   "name": "Nous Portal",
   "website": "https://portal.nousresearch.com",
   "keyUrl": "https://portal.nousresearch.com",
   "baseUrl": "https://inference-api.nousresearch.com/v1",
   "free": "free",
   "signup": "card",
   "rateLimit": "Standard rate limits (figures not published)",
   "dailyLimit": "Free models only (no monthly credit)",
   "verified": false,
   "models": [
    {
     "id": "stepfun/step-3.7-flash:free",
     "name": "StepFun Step 3.7 Flash",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "upstage/solar-mini4:free",
     "name": "Upstage Solar Mini 4",
     "contextTokens": 524000,
     "vision": false
    },
    {
     "id": "qwen/qwen4-max:free",
     "name": "Qwen4 Max",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "tencent/hy4-flash:free",
     "name": "Hunyuan Hy4 Flash",
     "contextTokens": 1050000,
     "vision": false
    }
   ]
  },
  {
   "slug": "novita-ai",
   "name": "Novita AI",
   "website": "https://novita.ai/",
   "keyUrl": "https://novita.ai/",
   "baseUrl": "https://api.novita.ai/v3/openai",
   "free": "trial",
   "signup": "account",
   "rateLimit": "60 RPM",
   "dailyLimit": "Credit-based",
   "verified": true,
   "models": [
    {
     "id": "zai-org/glm-5.3",
     "name": "GLM 5.3",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "qwen/qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "meta-llama/llama-3.3-70b-instruct",
     "name": "Llama 3.3 70B Instruct",
     "contextTokens": 131000,
     "vision": false
    }
   ]
  },
  {
   "slug": "nvidia-nim",
   "name": "NVIDIA NIM",
   "website": "https://build.nvidia.com/explore/discover",
   "keyUrl": "https://build.nvidia.com/explore/discover",
   "baseUrl": "https://integrate.api.nvidia.com/v1",
   "free": "free",
   "signup": "phone",
   "rateLimit": "~40 RPM (varies per model, not published)",
   "dailyLimit": "-",
   "verified": true,
   "models": [
    {
     "id": "z-ai/glm-5.3-flash",
     "name": "GLM-5.3 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nvidia/riva-translate-4b-instruct-v2",
     "name": "Riva Translate 4B v2",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "nvidia/cosmos-reason2-8b",
     "name": "Cosmos Reason 2 8B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "meta/muse-glimmer-30b",
     "name": "Muse Glimmer 30B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "google/gemma-3-12b-it",
     "name": "Gemma 3 12B IT",
     "contextTokens": 128000,
     "vision": true
    },
    {
     "id": "nvidia/nemotron-3.5-bolt-e4b",
     "name": "Nemotron 3.5 Bolt E4B (vision)",
     "contextTokens": 128000,
     "vision": true
    },
    {
     "id": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
     "name": "Nemotron 3 Nano Omni 30B (reasoning)",
     "contextTokens": 256000,
     "vision": true
    },
    {
     "id": "google/gemma-4-31b-it",
     "name": "Gemma 4 31B IT",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "minimaxai/minimax-m3.1-flash",
     "name": "MiniMax M3.1 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "mistralai/mistral-large-4-1t-a52b",
     "name": "Mistral Large 4",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "stepfun-ai/step-5-preview",
     "name": "Step 5 Preview",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-super-vl-120b-a12b",
     "name": "Nemotron 3.5 Super VL",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "nvidia/nemotron-3-ultra-550b-a55b",
     "name": "Nemotron 3 Ultra 550B A55B",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-lightning-30b-a3b",
     "name": "Nemotron 3.5 Lightning 30B A3B",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "moonshotai/kimi-k3.1-pro",
     "name": "Kimi K3.1 Pro",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "poolside/laguna-xs-2.1",
     "name": "Laguna XS 2.1",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "openrouter",
   "name": "OpenRouter",
   "website": "https://openrouter.ai/",
   "keyUrl": "https://openrouter.ai/",
   "baseUrl": "https://openrouter.ai/api/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "20 requests/minute",
   "dailyLimit": "50 requests/day (up to 1000 with $10 topup)",
   "verified": true,
   "models": [
    {
     "id": "google/gemma-4-31b-it:free",
     "name": "Gemma 4 31B IT",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3-ultra-550b-a55b:free",
     "name": "NVIDIA Nemotron 3 Ultra",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "recursive/flint-v1.0:free",
     "name": "Recursive Flint v1.0 (free)",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-super-vl:free",
     "name": "Nemotron 3.5 Super VL",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
     "name": "Nemotron 3 Nano Omni 30B A3B Reasoning",
     "contextTokens": 256000,
     "vision": true
    },
    {
     "id": "google/gemma-4-26b-a4b-it:free",
     "name": "Gemma 4 26B A4B IT",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "cohere/north-mini-code:free",
     "name": "Cohere North Mini Code",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "dots-studio/dots-3-note-preview:free",
     "name": "Dots3-Note Preview",
     "contextTokens": 512000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-lightning:free",
     "name": "NVIDIA Nemotron 3.5 Lightning",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "baidu/ernie-5.5-flash-preview:free",
     "name": "ERNIE 5.5 Flash Preview",
     "contextTokens": 1020000,
     "vision": false
    },
    {
     "id": "inclusionai/ling-3.2-flash:free",
     "name": "Ling 3.2 Flash",
     "contextTokens": 1050000,
     "vision": false
    },
    {
     "id": "liquid/lfm-3-1.7b:free",
     "name": "LFM3 1.7B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "particle-ai/particle-1:free",
     "name": "Particle-1",
     "contextTokens": 1050000,
     "vision": false
    }
   ]
  },
  {
   "slug": "opentyphoon",
   "name": "OpenTyphoon (Typhoon API)",
   "website": "https://opentyphoon.ai",
   "keyUrl": "https://opentyphoon.ai",
   "baseUrl": "https://api.opentyphoon.ai/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "5 requests/second, 200 RPM (text models); 20 RPM for OCR",
   "dailyLimit": "No daily cap published",
   "verified": true,
   "models": [
    {
     "id": "typhoon-v2.5-30b-a3b-instruct",
     "name": "Typhoon 2.5 30B A3B Instruct",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "orcarouter",
   "name": "OrcaRouter",
   "website": "https://www.orcarouter.ai/",
   "keyUrl": "https://www.orcarouter.ai/",
   "baseUrl": "https://api.orcarouter.ai/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "10 RPM without top-up (Hy4 preview: 50 RPM)",
   "dailyLimit": "50 requests/day without top-up (Hy4 preview: 250/day), reset at 00:00 UTC",
   "verified": true,
   "models": [
    {
     "id": "deepseek/deepseek-v4.1-flash-free",
     "name": "DeepSeek V4.1 Flash (Free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "deepseek/deepseek-v4-flash-free",
     "name": "DeepSeek V4 Flash (Free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "z-ai/glm-5.3-flash-free",
     "name": "GLM 5.3 Flash (Free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "tencent/hy4-preview-free",
     "name": "Tencent Hy4 preview (Free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "tencent/hy3-free",
     "name": "Tencent Hy3 (Free)",
     "contextTokens": 256000,
     "vision": false
    }
   ]
  },
  {
   "slug": "ovh-ai",
   "name": "OVH AI Endpoints",
   "website": "https://endpoints.ai.cloud.ovh.net/",
   "keyUrl": "https://endpoints.ai.cloud.ovh.net/",
   "baseUrl": "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "2 RPM per IP per model (anonymous, free); 400 RPM with a key (pay-as-you-go)",
   "dailyLimit": "Unspecified",
   "verified": true,
   "models": [
    {
     "id": "gpt-oss-120b",
     "name": "GPT OSS 120B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "Qwen2.5-VL-72B-Instruct",
     "name": "Qwen2.5 VL 72B Instruct",
     "contextTokens": 32000,
     "vision": true
    },
    {
     "id": "Mistral-Small-3.2-24B-Instruct-2506",
     "name": "Mistral Small 3.2 24B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "Meta-Llama-3_3-70B-Instruct",
     "name": "Llama 3.3 70B Instruct",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "gpt-oss-20b",
     "name": "GPT OSS 20B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "Qwen3.5-9B",
     "name": "Qwen3.5 9B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen3.5-397B-A17B",
     "name": "Qwen3.5 397B A17B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen3.6-27B",
     "name": "Qwen3.6 27B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen3.8-27B",
     "name": "Qwen3.8 27B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "DeepSeek-V4.1-Flash-1017",
     "name": "DeepSeek V4.1 Flash 1017",
     "contextTokens": 1050000,
     "vision": false
    },
    {
     "id": "qwen3.6-35b-a3b",
     "name": "Qwen3.6 35B A3B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "gemma-4-26b-a4b",
     "name": "Gemma 4 26B A4B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "qwen3-vl-30b-a3b",
     "name": "Qwen3 VL 30B A3B",
     "contextTokens": 33000,
     "vision": true
    },
    {
     "id": "nemotron3-nano-30b",
     "name": "Nemotron 3 Nano 30B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "nemotron3-omni-30b",
     "name": "Nemotron 3 Nano Omni 30B",
     "contextTokens": 131000,
     "vision": true
    },
    {
     "id": "laguna-xs-2.1",
     "name": "Laguna XS 2.1",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "solaria-3",
     "name": "Solaria 3",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "plugsky",
   "name": "Plugsky",
   "website": "https://plugsky.com/",
   "keyUrl": "https://plugsky.com/",
   "baseUrl": "https://api.plugsky.com/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "30 RPM",
   "dailyLimit": "500 requests/day (about 100/day for accounts created from 2 Nov 2026)",
   "verified": true,
   "models": [
    {
     "id": "plugsky-micro",
     "name": "plugsky-micro",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "plugsky-lite",
     "name": "plugsky-lite",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "pollinations-ai",
   "name": "Pollinations.ai",
   "website": "https://pollinations.ai",
   "keyUrl": "https://pollinations.ai",
   "baseUrl": "https://gen.pollinations.ai/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "API key required (anonymous access removed); no card",
   "dailyLimit": "Free usage paid from Quest Pollen earned in the dashboard",
   "verified": true,
   "models": [
    {
     "id": "openai/gpt-oss-20b",
     "name": "GPT-OSS 20B",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "mistralai/mistral-large-3",
     "name": "Mistral Large 3",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "moonshotai/kimi-k2.6",
     "name": "Kimi K2.6",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "z-ai/glm-5.3-flash",
     "name": "GLM 5.3 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "deepseek/deepseek-v4-flash",
     "name": "DeepSeek V4 Flash",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  },
  {
   "slug": "qwen-alibaba",
   "name": "Qwen (Alibaba)",
   "website": "https://bailian.console.alibabacloud.com/",
   "keyUrl": "https://bailian.console.alibabacloud.com/",
   "baseUrl": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "60 RPM",
   "dailyLimit": "Credit-based",
   "verified": true,
   "models": [
    {
     "id": "qwen3.8-flash",
     "name": "Qwen3.8 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "qwen3.7-plus",
     "name": "Qwen3.7 Plus",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "qwen3.8-max",
     "name": "Qwen3.8 Max",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "qwen3.7-max",
     "name": "Qwen3.7 Max",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "regolo-ai",
   "name": "Regolo.ai",
   "website": "https://regolo.ai",
   "keyUrl": "https://regolo.ai",
   "baseUrl": "https://api.regolo.ai/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "Not published (trial)",
   "dailyLimit": "1M tokens per day during the 30-day trial",
   "verified": true,
   "models": [
    {
     "id": "gpt-oss-120b",
     "name": "GPT-OSS 120B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "gemma4-31b",
     "name": "Gemma 4 31B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "glm5.2",
     "name": "GLM-5.2",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "mistral-small-4-119b",
     "name": "Mistral Small 4 119B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "apertus-70b",
     "name": "Apertus 70B",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "requesty",
   "name": "Requesty",
   "website": "https://requesty.ai/",
   "keyUrl": "https://requesty.ai/",
   "baseUrl": "https://router.requesty.ai/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "20 RPM on free models (60 RPM for paying orgs)",
   "dailyLimit": "200 requests/day (new orgs) / 1,000/day (paying orgs), shared across free models",
   "verified": true,
   "models": [
    {
     "id": "google/gemma-4-31b-it",
     "name": "Gemma 4 31B IT",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
     "name": "Nemotron 3 Nano Omni Reasoning",
     "contextTokens": 131000,
     "vision": true
    },
    {
     "id": "nvidia/nemotron-3-nano-30b-a3b",
     "name": "Nemotron 3 Nano 30B A3B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "mistral/leanstral-1-5",
     "name": "Mistral Leanstral 1.5",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "nvidia/muse-glimmer-30b",
     "name": "Meta Muse Glimmer 30B",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "novita/ling-3.1-flash",
     "name": "inclusionAI Ling 3.1 Flash",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3.5-lightning-30b-a3b",
     "name": "Nemotron 3.5 Lightning 30B A3B",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "nvidia/nemotron-3-ultra-550b-a55b",
     "name": "NVIDIA Nemotron 3 Ultra",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  },
  {
   "slug": "routeway",
   "name": "Routeway",
   "website": "https://routeway.ai/",
   "keyUrl": "https://routeway.ai/",
   "baseUrl": "https://api.routeway.ai/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "5 RPM on :free models",
   "dailyLimit": "200 requests/day",
   "verified": true,
   "models": [
    {
     "id": "minimax-m3.1-flash:free",
     "name": "MiniMax M3.1 Flash (free)",
     "contextTokens": 42000,
     "vision": false
    }
   ]
  },
  {
   "slug": "runcrate",
   "name": "Runcrate (free inference)",
   "website": "https://www.runcrate.ai/inference/free",
   "keyUrl": "https://www.runcrate.ai/inference/free",
   "baseUrl": "https://api.runcrate.ai/v1",
   "free": "free",
   "signup": "none",
   "rateLimit": "See provider",
   "dailyLimit": "See provider",
   "verified": true,
   "models": [
    {
     "id": "openai/gpt-oss-120b",
     "name": "gpt-oss 120B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen/Qwen3.8-Flash",
     "name": "Qwen3.8 Flash",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "sail-research",
   "name": "Sail Research",
   "website": "https://docs.sailresearch.com/pricing",
   "keyUrl": "https://docs.sailresearch.com/pricing",
   "baseUrl": "https://api.sailresearch.com/v1",
   "free": "trial",
   "signup": "card",
   "rateLimit": "Not published for Free plan (most relaxed on flex window)",
   "dailyLimit": "Credit-based",
   "verified": false,
   "models": [
    {
     "id": "moonshotai/Kimi-K3",
     "name": "Kimi K3",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "zai-org/GLM-5.3",
     "name": "GLM 5.3",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "zai-org/GLM-5.3-Flash",
     "name": "GLM 5.3 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4.1-Flash-1017",
     "name": "DeepSeek V4.1 Flash 1017",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-V4-Pro-0813",
     "name": "DeepSeek V4 Pro 0813",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "google/gemma-4-31B-it",
     "name": "Gemma 4 31B IT",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "sarvam-ai",
   "name": "Sarvam AI",
   "website": "https://www.sarvam.ai/api-pricing",
   "keyUrl": "https://www.sarvam.ai/api-pricing",
   "baseUrl": "https://api.sarvam.ai/v1",
   "free": "trial",
   "signup": "phone",
   "rateLimit": "Not published (higher on Enterprise)",
   "dailyLimit": "Credit-based",
   "verified": true,
   "models": [
    {
     "id": "sarvam-105b",
     "name": "Sarvam 105B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "sarvam-105b-conversations",
     "name": "Sarvam 105B Conversations",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "scaleway",
   "name": "Scaleway Generative APIs",
   "website": "https://console.scaleway.com/generative-api/models",
   "keyUrl": "https://console.scaleway.com/generative-api/models",
   "baseUrl": "https://api.scaleway.ai/v1",
   "free": "trial",
   "signup": "account",
   "rateLimit": "Organization quota in tokens/minute (see console)",
   "dailyLimit": "Credit-based",
   "verified": true,
   "models": [
    {
     "id": "gpt-oss-120b",
     "name": "GPT-OSS 120B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "voxtral-small-24b-2507",
     "name": "Voxtral Small 24B",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "holo2-30b-a3b",
     "name": "Holo2 30B A3B",
     "contextTokens": 22000,
     "vision": false
    },
    {
     "id": "pixtral-12b-2409",
     "name": "Pixtral 12B",
     "contextTokens": 128000,
     "vision": true
    },
    {
     "id": "gemma-3-27b-it",
     "name": "Gemma 3 27B IT",
     "contextTokens": 40000,
     "vision": true
    },
    {
     "id": "qwen3-coder-30b-a3b-instruct",
     "name": "Qwen3 Coder 30B A3B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "devstral-2-123b-instruct-2512",
     "name": "Devstral 2 123B",
     "contextTokens": 200000,
     "vision": false
    },
    {
     "id": "deepseek-v4.1-flash-1017",
     "name": "DeepSeek V4.1 Flash (1017)",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "qwen3-235b-a22b-instruct-2507",
     "name": "Qwen3 235B A22B Instruct 2507",
     "contextTokens": 250000,
     "vision": false
    },
    {
     "id": "glm-5.3",
     "name": "GLM 5.3",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "gemma-4-26b-a4b-it",
     "name": "Gemma 4 26B A4B IT",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "qwen3.6-35b-a3b",
     "name": "Qwen3.6 35B A3B",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "deepseek-v4-flash-0731",
     "name": "DeepSeek V4 Flash (0731)",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "mistral-medium-3.5-128b",
     "name": "Mistral Medium 3.5 128B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "mistral-small-3.2-24b-instruct-2506",
     "name": "Mistral Small 3.2 24B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "llama-3.3-70b-instruct",
     "name": "Llama 3.3 70B Instruct",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "qwen3.5-397b-a17b",
     "name": "Qwen3.5 397B A17B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "sea-lion",
   "name": "SEA-LION API",
   "website": "https://docs.sea-lion.ai/guides/inferencing/api",
   "keyUrl": "https://docs.sea-lion.ai/guides/inferencing/api",
   "baseUrl": "https://api.sea-lion.ai/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "10 requests/minute per user (increase on request: sealion@aisingapore.org)",
   "dailyLimit": "Not published",
   "verified": true,
   "models": [
    {
     "id": "aisingapore/Qwen-SEA-LION-v4.5-27B-IT",
     "name": "Qwen SEA-LION v4.5 27B Instruct",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "aisingapore/Llama-SEA-LION-v3.5-70B-R",
     "name": "Llama SEA-LION v3.5 70B Reasoning",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "sensenova",
   "name": "SenseNova (SenseTime)",
   "website": "https://www.sensenova.cn/token-plan",
   "keyUrl": "https://www.sensenova.cn/token-plan",
   "baseUrl": "https://token.sensenova.cn/v1",
   "free": "free",
   "signup": "phone",
   "rateLimit": "Not published",
   "dailyLimit": "Not published (\\\"限时放量\\\" during public beta)",
   "verified": false,
   "models": [
    {
     "id": "sensenova-6.8-flash-lite",
     "name": "SenseNova 6.8 Flash Lite",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "siliconflow",
   "name": "SiliconFlow",
   "website": "https://www.siliconflow.cn/pricing",
   "keyUrl": "https://www.siliconflow.cn/pricing",
   "baseUrl": "https://api.siliconflow.cn/v1",
   "free": "free",
   "signup": "phone",
   "rateLimit": "Fixed limits on free models, shown in the console after login",
   "dailyLimit": "Not published on the public site",
   "verified": true,
   "models": [
    {
     "id": "THUDM/GLM-Z1-9B-0414",
     "name": "GLM-Z1 9B",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "Qwen/Qwen2.5-7B-Instruct",
     "name": "Qwen2.5 7B Instruct",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "XingChenAGI/Xing4.0-29B",
     "name": "Xing4.0 29B A4B",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "THUDM/GLM-4-9B-0414",
     "name": "GLM-4 9B 0414",
     "contextTokens": 32000,
     "vision": false
    },
    {
     "id": "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
     "name": "DeepSeek R1 0528 Qwen3 8B",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "Qwen/Qwen3.5-4B",
     "name": "Qwen3.5 4B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "Qwen/Qwen3-8B",
     "name": "Qwen3 8B",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "simplellm",
   "name": "SimpleLLM",
   "website": "https://simplellm.eu/docs/",
   "keyUrl": "https://simplellm.eu/docs/",
   "baseUrl": "https://api.simplellm.eu/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Account-specific (read via GET /v1/rate-limit)",
   "dailyLimit": "Free-model hourly/daily request and token allowances (values per account, not published)",
   "verified": false,
   "models": [
    {
     "id": "free-Llama-3.1-8B-Instruct",
     "name": "Llama 3.1 8B Free",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "free-gemma-4-E4B",
     "name": "Gemma E4B Free",
     "contextTokens": 50000,
     "vision": false
    }
   ]
  },
  {
   "slug": "token-harbor",
   "name": "Token Harbor",
   "website": "https://tokenharbor.ai",
   "keyUrl": "https://tokenharbor.ai",
   "baseUrl": "https://tokenharbor.ai/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "60 requests/min and 1,800/hour per account (100/min, 3,000/hour per IP)",
   "dailyLimit": "Free allowance, resets on a rolling 7-day period",
   "verified": true,
   "models": [
    {
     "id": "deepseek-v4.1-flash:free",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "mimo-v2.6-flash:free",
     "name": "MiMo V2.6 Flash",
     "contextTokens": null,
     "vision": false
    },
    {
     "id": "th-rudder",
     "name": "TH-Rudder",
     "contextTokens": null,
     "vision": false
    }
   ]
  },
  {
   "slug": "uncensoredlabs",
   "name": "UncensoredLabs",
   "website": "https://uncensoredlabs.dev/",
   "keyUrl": "https://uncensoredlabs.dev/",
   "baseUrl": "https://uncensoredlabs.dev/v1",
   "free": "trial",
   "signup": "none",
   "rateLimit": "Not published (HTTP 429 with Retry-After when limited)",
   "dailyLimit": "No daily quota published",
   "verified": true,
   "models": [
    {
     "id": "deepseek-v4.1-flash-fast",
     "name": "DeepSeek V4.1 Flash 1017",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "deepseek-v4.1-flash-1017-abliterated",
     "name": "DeepSeek V4.1 Flash 1017 Abliterated",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "deepseek-v4.1-flash-abliterated-fast",
     "name": "DeepSeek V4.1 Flash 1017 Fast Abliterated",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "minimax-m3.1-flash",
     "name": "MiniMax M3.1 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "kimi-k3.1-pro",
     "name": "Kimi K3.1 Pro",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "kimi-k3.1-pro-abliterated",
     "name": "Kimi K3.1 Pro Abliterated",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "glm-5.3-abliterated",
     "name": "GLM-5.3 Abliterated",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "glm-5.3-flash-abliterated",
     "name": "GLM-5.3 Flash Abliterated",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  },
  {
   "slug": "vaaya",
   "name": "Vaaya",
   "website": "https://vaaya.ai/",
   "keyUrl": "https://vaaya.ai/",
   "baseUrl": "https://vaaya.ai/api/llm/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "30 requests per minute",
   "dailyLimit": "200,000 tokens per day, shared across free models",
   "verified": true,
   "models": [
    {
     "id": "vaaya/free",
     "name": "Vaaya Free (default: GPT-OSS 120B)",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "openai/gpt-oss-120b:free",
     "name": "GPT-OSS 120B",
     "contextTokens": 131000,
     "vision": false
    },
    {
     "id": "deepseek/deepseek-v4-flash:free",
     "name": "DeepSeek V4 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "google/gemma-4-26b-a4b-it:free",
     "name": "Gemma 4 26B",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "openai/gpt-oss-20b:free",
     "name": "GPT-OSS 20B",
     "contextTokens": 131000,
     "vision": false
    }
   ]
  },
  {
   "slug": "vercel-ai-gateway",
   "name": "Vercel AI Gateway",
   "website": "https://vercel.com/ai-gateway",
   "keyUrl": "https://vercel.com/ai-gateway",
   "baseUrl": "https://ai-gateway.vercel.sh/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Lower per-model limits than the paid tier (429 on excess)",
   "dailyLimit": "$5 monthly credit; Free Tier eligible models only",
   "verified": true,
   "models": [
    {
     "id": "nvidia/nemotron-3.5-lightning-free",
     "name": "Nemotron 3.5 Lightning (free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "meta/llama-3.3-70b",
     "name": "Llama 3.3 70B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "minimax/minimax-m3.1-flash",
     "name": "MiniMax M3.1 Flash",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "zai/glm-4.7-flash",
     "name": "GLM-4.7 Flash",
     "contextTokens": 200000,
     "vision": false
    },
    {
     "id": "google/gemini-2.5-flash",
     "name": "Gemini 2.5 Flash",
     "contextTokens": 1000000,
     "vision": true
    },
    {
     "id": "openai/gpt-oss-120b",
     "name": "GPT-OSS 120B",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "reflection/beam-free",
     "name": "Beam 1.0 (free)",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "humansand/ampersand-v0.1",
     "name": "Ampersand v0.1",
     "contextTokens": 1000000,
     "vision": false
    },
    {
     "id": "recursive/flint-v1.0",
     "name": "Recursive Flint v1.0",
     "contextTokens": 262000,
     "vision": false
    },
    {
     "id": "stealth/glyph-cluster",
     "name": "Glyph Cluster",
     "contextTokens": 256000,
     "vision": false
    }
   ]
  },
  {
   "slug": "vlm-run",
   "name": "VLM Run Gateway",
   "website": "https://docs.vlm.run/gateway/rate-limits",
   "keyUrl": "https://docs.vlm.run/gateway/rate-limits",
   "baseUrl": "https://gateway.vlm.run/v1/openai",
   "free": "trial",
   "signup": "none",
   "rateLimit": "Anonymous: 10/min, 30/hr per IP; with free key: 240/min, 10,000/hr",
   "dailyLimit": "Anonymous: 100 requests/day per IP",
   "verified": true,
   "models": [
    {
     "id": "qwen/qwen3.8-27b",
     "name": "Qwen3.8 27B",
     "contextTokens": 168000,
     "vision": false
    },
    {
     "id": "google/gemma4-26b-a4b-it",
     "name": "Gemma 4 26B A4B IT",
     "contextTokens": 82000,
     "vision": false
    },
    {
     "id": "qwen/qwen3.5-0.8b",
     "name": "Qwen3.5 0.8B",
     "contextTokens": 82000,
     "vision": false
    },
    {
     "id": "google/diffusiongemma-26b-a4b-it",
     "name": "DiffusionGemma 26B A4B",
     "contextTokens": 82000,
     "vision": false
    }
   ]
  },
  {
   "slug": "volcengine-ark",
   "name": "Volcengine Ark (ByteDance Doubao)",
   "website": "https://www.volcengine.com/product/ark",
   "keyUrl": "https://www.volcengine.com/product/ark",
   "baseUrl": "https://ark.cn-beijing.volces.com/api/v3",
   "free": "trial",
   "signup": "phone",
   "rateLimit": "Up to 500 RPM and 1M TPM for the listed models (not guaranteed)",
   "dailyLimit": "See provider",
   "verified": true,
   "models": [
    {
     "id": "doubao-seed-2-1-pro-260915",
     "name": "Doubao Seed 2.1 Pro",
     "contextTokens": 1024000,
     "vision": false
    },
    {
     "id": "doubao-seed-2-1-turbo-260628",
     "name": "Doubao Seed 2.1 Turbo",
     "contextTokens": 256000,
     "vision": false
    },
    {
     "id": "doubao-seed-evolving",
     "name": "Doubao Seed Evolving",
     "contextTokens": 1024000,
     "vision": false
    }
   ]
  },
  {
   "slug": "z-ai",
   "name": "Z.AI (GLM)",
   "website": "https://z.ai/",
   "keyUrl": "https://z.ai/",
   "baseUrl": "https://api.z.ai/api/paas/v4",
   "free": "free",
   "signup": "account",
   "rateLimit": "~1 request/second (Flash models)",
   "dailyLimit": "~1,000 requests/day (Flash tier)",
   "verified": false,
   "models": [
    {
     "id": "glm-4.6v-flash",
     "name": "GLM-4.6V-Flash (vision)",
     "contextTokens": null,
     "vision": true
    },
    {
     "id": "glm-4.5-flash",
     "name": "GLM-4.5-Flash",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "glm-4.7-flash",
     "name": "GLM-4.7-Flash",
     "contextTokens": 128000,
     "vision": false
    }
   ]
  },
  {
   "slug": "zhipu-bigmodel",
   "name": "Zhipu BigModel (China)",
   "website": "https://docs.bigmodel.cn/cn/guide/start/model-overview",
   "keyUrl": "https://docs.bigmodel.cn/cn/guide/start/model-overview",
   "baseUrl": "https://open.bigmodel.cn/api/paas/v4",
   "free": "free",
   "signup": "phone",
   "rateLimit": "Low concurrency on free Flash models (GLM-4.7-Flash reported at 1 concurrent request)",
   "dailyLimit": "Not published",
   "verified": true,
   "models": [
    {
     "id": "glm-4.7-flash",
     "name": "GLM-4.7-Flash",
     "contextTokens": 200000,
     "vision": false
    },
    {
     "id": "glm-4.5-flash",
     "name": "GLM-4.5-Flash",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "glm-4-flash-250414",
     "name": "GLM-4-Flash-250414",
     "contextTokens": 128000,
     "vision": false
    },
    {
     "id": "glm-4.6v-flash",
     "name": "GLM-4.6V-Flash (vision)",
     "contextTokens": 128000,
     "vision": true
    },
    {
     "id": "glm-4.1v-thinking-flash",
     "name": "GLM-4.1V-Thinking-Flash",
     "contextTokens": 64000,
     "vision": true
    },
    {
     "id": "glm-4v-flash",
     "name": "GLM-4V-Flash",
     "contextTokens": 16000,
     "vision": false
    }
   ]
  },
  {
   "slug": "zro",
   "name": "Zro (MoonMath)",
   "website": "https://zro.moonmath.ai",
   "keyUrl": "https://zro.moonmath.ai",
   "baseUrl": "https://zro.moonmath.ai/v1",
   "free": "free",
   "signup": "account",
   "rateLimit": "Daily usage allowance (amount not published)",
   "dailyLimit": "Resets every day (Flash models only)",
   "verified": true,
   "models": [
    {
     "id": "deepseek-v4.1-flash",
     "name": "DeepSeek V4.1 Flash",
     "contextTokens": 1000000,
     "vision": false
    }
   ]
  }
 ]
};
