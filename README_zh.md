# Vision Bridge Skill

[![CI](https://github.com/asuojun/vision-bridge-skill/actions/workflows/ci.yml/badge.svg)](https://github.com/asuojun/vision-bridge-skill/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[English](README.md) | 简体中文

通过支持图片输入的 **OpenAI-compatible Chat Completions API**，为没有原生多模态能力的 Agent 增加识图、OCR、截图排障和图表分析能力。

> OpenAI-compatible 只表示接口格式兼容。所选模型仍然必须支持 `image_url` 图片输入。

## 目录结构

```text
vision-bridge-skill/
├── SKILL.md
├── scripts/
│   └── vision.js
├── references/
│   └── configuration.md
├── test/
│   └── vision.test.js
├── .github/workflows/ci.yml
├── .env.example
├── .gitignore
├── LICENSE
├── package.json
├── README.md
└── README_zh.md
```

## 安装

### Claude Code

```bash
git clone https://github.com/asuojun/vision-bridge-skill.git \
  ~/.claude/skills/vision-bridge
```

### Codex 等支持 `SKILL.md` 的 Agent

将仓库放入对应 Agent 的 Skill 搜索目录，并保留根目录中的 `SKILL.md`。部分 Codex 环境使用：

```bash
git clone https://github.com/asuojun/vision-bridge-skill.git \
  ~/.codex/skills/vision-bridge
```

## 配置

复制示例配置：

```bash
cp .env.example .env
```

填写：

```dotenv
OPENAI_API_KEY=your-api-key
OPENAI_BASE_URL=https://provider.example/v1
VISION_MODEL=your-vision-capable-model
```

无鉴权本地服务可以省略 `OPENAI_API_KEY`：

```dotenv
OPENAI_BASE_URL=http://127.0.0.1:8000/v1
VISION_MODEL=local-vlm
```

脚本只自动读取 Skill 根目录的 `.env`。如果需要使用其他配置文件，请明确设置：

```bash
export VISION_ENV_FILE=/absolute/path/to/vision.env
```

完整配置见 [`references/configuration.md`](references/configuration.md)。

## 直接使用

```bash
node scripts/vision.js ./screenshot.png "识别截图中的报错并给出排查建议"
```

网络图片：

```bash
node scripts/vision.js https://example.com/chart.png "分析图表的趋势和异常点"
```

OCR：

```bash
node scripts/vision.js --detail high ./scan.jpg \
  --prompt "逐行提取所有文字，不确定字符使用 [?] 标记"
```

JSON 输出：

```bash
node scripts/vision.js --json ./image.png "描述图片"
```

查看参数：

```bash
node scripts/vision.js --help
```

## API 兼容要求

服务端必须支持：

1. `POST /chat/completions`
2. OpenAI 风格的 `model` 和 `messages`
3. 数组形式的 `messages[].content`
4. `text` 和 `image_url` content part
5. 图片 URL 或 base64 data URL
6. `choices[0].message.content` 响应

部分模型使用 `max_completion_tokens` 而不是 `max_tokens`：

```bash
export VISION_MAX_TOKENS_FIELD=max_completion_tokens
```

如果服务不接受可选的 `detail` 字段：

```bash
export VISION_DETAIL=none
```

## 隐私说明

图片会发送给你配置的视觉 API。发送身份证件、密钥截图、客户数据、内部系统或其他敏感内容前，应确认用户授权和服务商的数据处理政策。

脚本不会扫描目录，也不会自动读取当前工作目录中的 `.env`。不要把 API Key 写入仓库、Issue、日志或截图。

## 测试

要求 Node.js 18 或更高版本：

```bash
npm install
npm run ci
```

测试使用本地 mock server，不会调用真实视觉 API。

## License

[MIT](LICENSE)
