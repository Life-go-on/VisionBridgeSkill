# Configuration

## Required

| Variable | Description |
|---|---|
| `VISION_MODEL` | Vision-capable model name |

Hosted providers normally also require `OPENAI_API_KEY`. No-auth local services may omit it.

## Optional

| Variable | Default | Description |
|---|---:|---|
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | API root or full `/chat/completions` endpoint |
| `OPENAI_API_KEY` | none | Bearer token |
| `OPENAI_MODEL` | none | Fallback when `VISION_MODEL` is unset |
| `VISION_MAX_TOKENS` | `1024` | Output token limit |
| `VISION_MAX_TOKENS_FIELD` | `max_tokens` | `max_tokens`, `max_completion_tokens`, or `none` |
| `VISION_TIMEOUT_MS` | `120000` | Total request deadline |
| `VISION_MAX_IMAGE_BYTES` | `20971520` | Local/data URL image limit |
| `VISION_MAX_RESPONSE_BYTES` | `2097152` | API response limit |
| `VISION_DETAIL` | `auto` | `auto`, `low`, `high`, or `none` |
| `VISION_EXTRA_HEADERS` | none | Additional HTTP headers as a JSON object |
| `VISION_ENV_FILE` | none | Explicit `.env` path |

## `.env`

By default the script only reads `.env` from the Skill root. It does not automatically trust `.env` files in arbitrary working directories.

```dotenv
OPENAI_API_KEY=replace-me
OPENAI_BASE_URL=https://provider.example/v1
VISION_MODEL=replace-with-a-vision-capable-model
VISION_MAX_TOKENS=1024
VISION_MAX_TOKENS_FIELD=max_tokens
VISION_TIMEOUT_MS=120000
VISION_DETAIL=auto
```

Existing process environment variables take precedence.

## Local service

```dotenv
OPENAI_BASE_URL=http://127.0.0.1:8000/v1
VISION_MODEL=local-vlm
```

## DashScope compatible mode

New configurations should use the standard variables:

```dotenv
OPENAI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
OPENAI_API_KEY=...
VISION_MODEL=<Qwen vision-capable model>
```

Legacy `DASHSCOPE_API_KEY` and `DASHSCOPE_BASE_URL` are also supported. A legacy key is never combined with a standard provider URL.

## Extra headers

```bash
export VISION_EXTRA_HEADERS='{"X-Tenant-ID":"example"}'
```

`Host`, `Content-Length`, `Connection`, and `Transfer-Encoding` cannot be overridden.

## Endpoint construction

```text
OPENAI_BASE_URL=https://gateway.example/v1
request=https://gateway.example/v1/chat/completions
```

A full endpoint and its query parameters are preserved.

## Compatibility

The provider must support array-form Chat Completions message content with `text` and `image_url` parts. The selected model must accept image input; a text-only model remains text-only.
