#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

const VERSION = "0.1.0";
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_DASHSCOPE_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1";
const DEFAULT_PROMPT = "请详细描述这张图片的内容。";
const DEFAULT_MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MIME_TYPES = {
  ".bmp": "image/bmp", ".gif": "image/gif", ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
};
const BLOCKED_HEADERS = new Set(["connection", "content-length", "host", "transfer-encoding"]);

function parseEnvFile(content) {
  const values = {};
  content.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const normalized = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const separator = normalized.indexOf("=");
    if (separator <= 0) throw new Error(`.env 第 ${index + 1} 行格式无效`);
    const key = normalized.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`.env 变量名无效: ${key}`);
    let value = normalized.slice(separator + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    values[key] = value;
  });
  return values;
}

function loadEnv(env = process.env, cwd = process.cwd()) {
  const envPath = env.VISION_ENV_FILE
    ? path.resolve(cwd, env.VISION_ENV_FILE)
    : path.resolve(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) {
    if (env.VISION_ENV_FILE) throw new Error(`VISION_ENV_FILE 不存在: ${envPath}`);
    return null;
  }
  const values = parseEnvFile(fs.readFileSync(envPath, "utf8"));
  Object.entries(values).forEach(([key, value]) => {
    if (env[key] === undefined) env[key] = value;
  });
  return envPath;
}

function parsePositiveInteger(value, name) {
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text)) throw new Error(`${name} 必须是正整数`);
  const number = Number(text);
  if (!Number.isSafeInteger(number)) throw new Error(`${name} 超出安全整数范围`);
  return number;
}

function parseExtraHeaders(rawValue) {
  if (!rawValue) return {};
  let headers;
  try { headers = JSON.parse(rawValue); }
  catch (error) { throw new Error(`VISION_EXTRA_HEADERS 不是有效 JSON: ${error.message}`); }
  if (!headers || Array.isArray(headers) || typeof headers !== "object") {
    throw new Error("VISION_EXTRA_HEADERS 必须是 JSON 对象");
  }
  return Object.fromEntries(Object.entries(headers).map(([key, value]) => {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key)) throw new Error(`无效 Header 名称: ${key}`);
    if (BLOCKED_HEADERS.has(key.toLowerCase())) throw new Error(`不允许覆盖 Header: ${key}`);
    if (value === null || typeof value === "object") throw new Error(`Header ${key} 的值必须是标量`);
    return [key, String(value)];
  }));
}

function readOption(argv, index, option) {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`${option} 缺少参数`);
  return value;
}

function parseArgs(argv = process.argv.slice(2), env = process.env) {
  const standardConfig = Boolean(env.OPENAI_API_KEY || env.OPENAI_BASE_URL);
  const config = {
    apiKey: standardConfig ? (env.OPENAI_API_KEY || "") : (env.DASHSCOPE_API_KEY || ""),
    baseUrl: standardConfig
      ? (env.OPENAI_BASE_URL || DEFAULT_BASE_URL)
      : (env.DASHSCOPE_BASE_URL || (env.DASHSCOPE_API_KEY ? DEFAULT_DASHSCOPE_BASE_URL : DEFAULT_BASE_URL)),
    model: env.VISION_MODEL || env.OPENAI_MODEL || "",
    maxTokens: parsePositiveInteger(env.VISION_MAX_TOKENS || "1024", "VISION_MAX_TOKENS"),
    maxTokensField: env.VISION_MAX_TOKENS_FIELD || "max_tokens",
    timeoutMs: parsePositiveInteger(env.VISION_TIMEOUT_MS || "120000", "VISION_TIMEOUT_MS"),
    maxImageBytes: parsePositiveInteger(env.VISION_MAX_IMAGE_BYTES || DEFAULT_MAX_IMAGE_BYTES, "VISION_MAX_IMAGE_BYTES"),
    maxResponseBytes: parsePositiveInteger(env.VISION_MAX_RESPONSE_BYTES || DEFAULT_MAX_RESPONSE_BYTES, "VISION_MAX_RESPONSE_BYTES"),
    detail: env.VISION_DETAIL || "auto",
    extraHeaders: parseExtraHeaders(env.VISION_EXTRA_HEADERS),
    imageSource: "", prompt: "", json: false, help: false, version: false,
  };
  const promptParts = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") config.help = true;
    else if (arg === "-v" || arg === "--version") config.version = true;
    else if (arg === "--json") config.json = true;
    else if (arg === "--image" || arg === "--url") { config.imageSource = readOption(argv, index, arg); index += 1; }
    else if (arg === "--api-key") { config.apiKey = readOption(argv, index, arg); index += 1; }
    else if (arg === "--base-url") { config.baseUrl = readOption(argv, index, arg); index += 1; }
    else if (arg === "--model") { config.model = readOption(argv, index, arg); index += 1; }
    else if (arg === "--prompt") { config.prompt = readOption(argv, index, arg); index += 1; }
    else if (arg === "--max-tokens") { config.maxTokens = parsePositiveInteger(readOption(argv, index, arg), arg); index += 1; }
    else if (arg === "--max-tokens-field") { config.maxTokensField = readOption(argv, index, arg); index += 1; }
    else if (arg === "--timeout") { config.timeoutMs = parsePositiveInteger(readOption(argv, index, arg), arg); index += 1; }
    else if (arg === "--detail") { config.detail = readOption(argv, index, arg); index += 1; }
    else if (arg.startsWith("--")) throw new Error(`未知参数: ${arg}`);
    else if (!config.imageSource) config.imageSource = arg;
    else promptParts.push(arg);
  }

  if (!config.prompt) config.prompt = promptParts.join(" ") || DEFAULT_PROMPT;
  if (!["auto", "low", "high", "none"].includes(config.detail)) throw new Error("VISION_DETAIL 只能是 auto、low、high 或 none");
  if (!["max_tokens", "max_completion_tokens", "none"].includes(config.maxTokensField)) {
    throw new Error("VISION_MAX_TOKENS_FIELD 只能是 max_tokens、max_completion_tokens 或 none");
  }
  return config;
}

function estimateDataUrlBytes(dataUrl) {
  const separator = dataUrl.indexOf(",");
  if (separator < 0) throw new Error("图片 data URL 格式无效");
  const metadata = dataUrl.slice(0, separator);
  const payload = dataUrl.slice(separator + 1);
  if (!/;base64$/i.test(metadata)) {
    try { return Buffer.byteLength(decodeURIComponent(payload)); }
    catch { throw new Error("图片 data URL 包含无效 URL 编码"); }
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(payload) || payload.length % 4 === 1) {
    throw new Error("图片 data URL 包含无效 base64 数据");
  }
  return Buffer.from(payload, "base64").length;
}

function resolveImage(source, config, cwd = process.cwd()) {
  if (/^https?:\/\//i.test(source)) return source;
  if (source.startsWith("data:image/")) {
    const size = estimateDataUrlBytes(source);
    if (size > config.maxImageBytes) throw new Error(`图片超过 ${config.maxImageBytes} 字节限制`);
    return source;
  }
  const filePath = path.resolve(cwd, source);
  if (!fs.existsSync(filePath)) throw new Error(`文件不存在: ${filePath}`);
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error(`不是文件: ${filePath}`);
  if (stat.size > config.maxImageBytes) throw new Error(`图片超过 ${config.maxImageBytes} 字节限制`);
  const mimeType = MIME_TYPES[path.extname(filePath).toLowerCase()];
  if (!mimeType) throw new Error(`不支持的图片格式: ${path.extname(filePath) || "无扩展名"}`);
  return `data:${mimeType};base64,${fs.readFileSync(filePath).toString("base64")}`;
}

function buildCompletionUrl(baseUrl) {
  let url;
  try { url = new URL(baseUrl); }
  catch (error) { throw new Error(`OPENAI_BASE_URL 无效: ${error.message}`); }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("OPENAI_BASE_URL 必须使用 HTTP 或 HTTPS");
  const normalizedPath = url.pathname.replace(/\/+$/, "");
  url.pathname = normalizedPath.endsWith("/chat/completions") ? normalizedPath : `${normalizedPath}/chat/completions`;
  return url;
}

function buildPayload(config, imageUrl) {
  return {
    model: config.model,
    messages: [{ role: "user", content: [
      { type: "text", text: config.prompt },
      { type: "image_url", image_url: { url: imageUrl, ...(config.detail === "none" ? {} : { detail: config.detail }) } },
    ] }],
    stream: false,
    ...(config.maxTokensField === "none" ? {} : { [config.maxTokensField]: config.maxTokens }),
  };
}

function extractText(response) {
  const content = response?.choices?.[0]?.message?.content;
  if (typeof content === "string" && content) return content;
  if (Array.isArray(content)) {
    const text = content.map((item) => typeof item?.text === "string" ? item.text : "").filter(Boolean).join("\n");
    if (text) return text;
  }
  if (content !== undefined && content !== null) return JSON.stringify(content);
  throw new Error("API 响应中没有 choices[0].message.content");
}

function requestCompletion(config, imageUrl) {
  const url = buildCompletionUrl(config.baseUrl);
  const payload = buildPayload(config, imageUrl);
  const body = JSON.stringify(payload);
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request(url, { method: "POST", headers: {
      "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body),
      "User-Agent": `vision-bridge/${VERSION}`,
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}), ...config.extraHeaders,
    } }, (response) => {
      let data = "";
      let size = 0;
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        size += Buffer.byteLength(chunk);
        if (size > config.maxResponseBytes) response.destroy(new Error("API 响应过大"));
        else data += chunk;
      });
      response.on("error", reject);
      response.on("end", () => {
        try {
          let parsed;
          try { parsed = JSON.parse(data); } catch { throw new Error("API 返回的不是有效 JSON"); }
          if ((response.statusCode || 500) >= 400) {
            throw new Error(`API ${response.statusCode}: ${parsed?.error?.message || parsed?.message || data.slice(0, 500)}`);
          }
          resolve({ text: extractText(parsed), payload });
        } catch (error) { reject(error); }
      });
    });
    const deadline = setTimeout(() => request.destroy(new Error(`请求超时（${config.timeoutMs}ms）`)), config.timeoutMs);
    request.on("close", () => clearTimeout(deadline));
    request.on("error", reject);
    request.write(body);
    request.end();
  });
}

function validateConfig(config) {
  if (!config.imageSource) throw new Error("请提供图片路径或 HTTP(S) 图片 URL");
  if (!config.model) throw new Error("请设置 VISION_MODEL，且模型必须支持图片输入");
  buildCompletionUrl(config.baseUrl);
}

function helpText() {
  return `Vision Bridge ${VERSION}\n\nUsage:\n  node scripts/vision.js <image-path-or-url> [question]\n\nOptions:\n  --model <name>              Vision model\n  --base-url <url>            API root or full endpoint\n  --api-key <key>             Bearer token; prefer OPENAI_API_KEY\n  --prompt <text>             Question about the image\n  --detail <level>            auto, low, high, or none\n  --max-tokens <n>            Output token limit\n  --max-tokens-field <name>   max_tokens, max_completion_tokens, or none\n  --timeout <ms>              Total request deadline\n  --json                      JSON output\n  -v, --version               Version\n  -h, --help                  Help`;
}

async function main(argv = process.argv.slice(2), options = {}) {
  const env = options.env || process.env;
  const stdout = options.stdout || process.stdout;
  const stderr = options.stderr || process.stderr;
  try {
    loadEnv(env, options.cwd || process.cwd());
    const config = parseArgs(argv, env);
    if (config.help) { stdout.write(`${helpText()}\n`); return 0; }
    if (config.version) { stdout.write(`${VERSION}\n`); return 0; }
    validateConfig(config);
    const imageUrl = resolveImage(config.imageSource, config, options.cwd || process.cwd());
    const result = await requestCompletion(config, imageUrl);
    stdout.write(config.json ? `${JSON.stringify({ text: result.text, model: config.model }, null, 2)}\n` : `${result.text}\n`);
    return 0;
  } catch (error) {
    stderr.write(`Vision Bridge failed: ${error.message}\n`);
    return 1;
  }
}

if (require.main === module) main().then((code) => { process.exitCode = code; });

module.exports = {
  buildCompletionUrl, buildPayload, estimateDataUrlBytes, extractText, loadEnv,
  main, parseArgs, parseEnvFile, parseExtraHeaders, requestCompletion,
  resolveImage, validateConfig,
};
