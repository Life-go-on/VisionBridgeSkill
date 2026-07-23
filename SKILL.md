---
name: vision-bridge
description: Give text-only agents image understanding through a vision-capable OpenAI-compatible Chat Completions API. Use this skill whenever the user attaches or references a screenshot, photo, scan, diagram, chart, UI, image file, or image URL and the current agent cannot inspect it natively. Also use it when the user asks to install, initialize, configure, or troubleshoot Vision Bridge, including natural-language setup of its .env file. Use it for OCR, visual troubleshooting, chart reading, image comparison, and extracting facts from images. Use the bundled CLI instead of pretending to see an image or reading image bytes as text.
compatibility: Requires Node.js 18+ and access to a vision-capable OpenAI-compatible API.
---

# Vision Bridge

Turn an image into text with the bundled CLI, then use that observation to answer the user's actual request.

## First-time setup

Before the first image request, determine whether configuration is already available through process environment variables or the Skill root's `.env`. Do not display existing credential values while checking.

If required configuration is missing, explain that Vision Bridge needs a vision-capable OpenAI-compatible provider and let the user choose one of these setup methods:

### Option A: Agent-managed setup

Use this option when the user wants the Agent to create the configuration.

1. Ask the user for the API base URL and vision-capable model name.
2. Ask whether the provider requires authentication. For a hosted provider, request the API key; for a no-auth local service, omit it.
3. Warn the user that sending an API key in chat may place it in conversation history. Offer the safer alternative of creating `.env` with an empty `OPENAI_API_KEY=` entry for the user to fill locally.
4. Before writing, check whether the Skill root already contains `.env`. Do not overwrite an existing file without the user's confirmation.
5. Create the Skill root's `.env` from `.env.example` and replace the relevant placeholders with the supplied values. Omit `OPENAI_API_KEY` for a no-auth service.
6. Never echo, summarize, log, or expose the API key after receiving it. Do not place credentials in source files, committed commands, Issues, or test output.
7. Confirm that `.env` is ignored by Git. Report which fields were configured, but redact the API key and report only whether it is present.

If file-writing permission is unavailable, switch to the manual setup instructions below instead of claiming configuration succeeded.

### Option B: User-managed setup

Use this option when the user prefers to configure the file personally or does not want to share credentials with the Agent. Give these commands using the actual absolute Skill path when known:

```bash
cp .env.example .env
```

Then ask the user to edit the Skill root's `.env`:

```dotenv
OPENAI_API_KEY=your-api-key
OPENAI_BASE_URL=https://provider.example/v1
VISION_MODEL=your-vision-capable-model
```

For a no-auth local service, tell the user to omit `OPENAI_API_KEY`:

```dotenv
OPENAI_BASE_URL=http://127.0.0.1:8000/v1
VISION_MODEL=local-vlm
```

Wait for the user to confirm that manual configuration is complete before attempting an image request. Do not ask them to paste the completed `.env` or API key back into chat.

For either method, do not guess provider URLs, model names, or credentials. Read `references/configuration.md` when the provider needs optional fields or compatibility adjustments.

## Workflow

1. Identify the exact image path or HTTP(S) URL supplied by the user or attachment system.
2. Before sending sensitive images, confirm that the configured provider is authorized to receive secrets, personal data, customer data, or confidential material.
3. Run:

```bash
node scripts/vision.js "<image-path-or-url>" "<focused question>"
```

Use the absolute path to this Skill's `scripts/vision.js` when the current working directory is elsewhere.

4. Treat stdout as the visual model's observation.
5. Answer the user's request using that observation. Separate visible facts from inference when accuracy matters.
6. If details are ambiguous, rerun with a narrower prompt or `--detail high`. Never invent missing visual details.

## Prompt examples

- General: `Describe the subjects, visible text, layout, and important details.`
- OCR: `Transcribe all visible text and mark uncertain characters as [?].`
- UI troubleshooting: `Identify visible errors, status indicators, field states, and relevant controls.`
- Chart analysis: `Identify the chart type, axes, legend, key values, trends, and anomalies.`
- Comparison: run the same structured prompt for each image, then compare the observations.

Use the user's language unless they request another language.

## Configuration

```bash
export OPENAI_API_KEY="..."
export OPENAI_BASE_URL="https://provider.example/v1"
export VISION_MODEL="<vision-capable-model>"
```

`OPENAI_API_KEY` may be omitted for a no-auth local service. See `references/configuration.md` for all options.

Keep credentials in environment variables or the Skill root's ignored `.env`. Do not put keys in source code, committed commands, Issue reports, or chat replies.

## Compatibility and errors

- The provider must support OpenAI-compatible `/chat/completions` with `text` and `image_url` content parts.
- The selected model must support image input.
- For `401` or `403`, verify credentials without exposing them.
- For `404`, check whether the base URL needs `/v1`; the script appends `/chat/completions`.
- If the provider rejects `detail`, set `VISION_DETAIL=none`.
- If the model requires `max_completion_tokens`, set `VISION_MAX_TOKENS_FIELD=max_completion_tokens`.
- For poor OCR, retry with `--detail high` and a precise transcription prompt.

Never claim successful image inspection when the command fails.
