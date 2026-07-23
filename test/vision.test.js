"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Writable } = require("node:stream");
const test = require("node:test");
const vision = require("../scripts/vision.js");

function baseConfig(overrides = {}) {
  return {
    apiKey: "test-key",
    baseUrl: "https://example.test/v1",
    model: "vision-model",
    prompt: "Describe",
    maxTokens: 100,
    maxTokensField: "max_tokens",
    timeoutMs: 5000,
    maxImageBytes: 1024,
    maxResponseBytes: 1024 * 1024,
    detail: "auto",
    extraHeaders: {},
    ...overrides,
  };
}

function captureStream() {
  let output = "";
  return {
    stream: new Writable({ write(chunk, encoding, callback) { output += chunk; callback(); } }),
    read: () => output,
  };
}

test("standard provider configuration and positional prompt are parsed", () => {
  const config = vision.parseArgs(["image.png", "extract", "text"], {
    OPENAI_API_KEY: "key",
    OPENAI_BASE_URL: "https://provider.example/v1",
    VISION_MODEL: "vision-model",
  });
  assert.equal(config.apiKey, "key");
  assert.equal(config.imageSource, "image.png");
  assert.equal(config.prompt, "extract text");
});

test("legacy key is never combined with a standard provider URL", () => {
  const config = vision.parseArgs(["image.png"], {
    OPENAI_BASE_URL: "https://other.example/v1",
    DASHSCOPE_API_KEY: "must-not-leak",
    VISION_MODEL: "vision-model",
  });
  assert.equal(config.apiKey, "");
  assert.equal(config.baseUrl, "https://other.example/v1");
});

test("legacy key-only configuration keeps the legacy endpoint", () => {
  const config = vision.parseArgs(["image.png"], {
    DASHSCOPE_API_KEY: "legacy-key",
    VISION_MODEL: "qwen-vl",
  });
  assert.equal(config.baseUrl, "https://dashscope.aliyuncs.com/compatible-mode/v1");
});

test("numeric options are strict and unsafe headers are blocked", () => {
  assert.throws(() => vision.parseArgs(["--timeout", "1.5", "image.png"], {}), /正整数/);
  assert.throws(() => vision.parseArgs(["--max-tokens", "100junk", "image.png"], {}), /正整数/);
  assert.throws(() => vision.parseExtraHeaders('{"Content-Length":"1"}'), /不允许覆盖/);
});

test("env parser supports quoted JSON values", () => {
  assert.deepEqual(
    vision.parseEnvFile('VISION_EXTRA_HEADERS="{\\"X-Test\\":\\"ok\\"}"\n'),
    { VISION_EXTRA_HEADERS: '{"X-Test":"ok"}' },
  );
});

test("explicit env file loads without overriding existing values", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vision-env-"));
  fs.writeFileSync(path.join(directory, "vision.env"), "VISION_MODEL=file-model\nOPENAI_API_KEY=file-key\n");
  const env = { VISION_ENV_FILE: "vision.env", VISION_MODEL: "process-model" };
  try {
    vision.loadEnv(env, directory);
    assert.equal(env.VISION_MODEL, "process-model");
    assert.equal(env.OPENAI_API_KEY, "file-key");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("local image is encoded and malformed data URLs are rejected", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vision-image-"));
  fs.writeFileSync(path.join(directory, "sample.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  try {
    assert.equal(
      vision.resolveImage("sample.png", baseConfig(), directory),
      "data:image/png;base64,iVBORw==",
    );
    assert.throws(
      () => vision.estimateDataUrlBytes(`data:image/png;base64,${"=".repeat(1000)}`),
      /无效 base64/,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("full endpoints and query parameters are preserved", () => {
  assert.equal(
    vision.buildCompletionUrl("https://example.test/v1").toString(),
    "https://example.test/v1/chat/completions",
  );
  assert.equal(
    vision.buildCompletionUrl("https://example.test/v1/chat/completions?api-version=1").toString(),
    "https://example.test/v1/chat/completions?api-version=1",
  );
});

test("payload supports max_completion_tokens and omitted detail", () => {
  const payload = vision.buildPayload(
    baseConfig({ maxTokensField: "max_completion_tokens", detail: "none" }),
    "https://example.test/image.png",
  );
  assert.equal(payload.max_completion_tokens, 100);
  assert.equal(payload.max_tokens, undefined);
  assert.deepEqual(payload.messages[0].content[1], {
    type: "image_url",
    image_url: { url: "https://example.test/image.png" },
  });
});

test("compatible request sends image_url content and extracts text", async () => {
  let requestBody;
  const server = http.createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      requestBody = JSON.parse(body);
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ choices: [{ message: { content: "mock result" } }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const result = await vision.requestCompletion(
      baseConfig({ baseUrl: `http://127.0.0.1:${server.address().port}/v1` }),
      "data:image/png;base64,iVBORw==",
    );
    assert.equal(result.text, "mock result");
    assert.equal(requestBody.messages[0].content[1].type, "image_url");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("request timeout is a total deadline even when data keeps arriving", async () => {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    const timer = setInterval(() => response.write(" "), 10);
    setTimeout(() => { clearInterval(timer); response.end("{}"); }, 120);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await assert.rejects(
      vision.requestCompletion(
        baseConfig({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, timeoutMs: 35 }),
        "https://example.test/image.png",
      ),
      /请求超时/,
    );
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("help works without provider configuration", async () => {
  const stdout = captureStream();
  const stderr = captureStream();
  const code = await vision.main(["--help"], { env: {}, stdout: stdout.stream, stderr: stderr.stream });
  assert.equal(code, 0);
  assert.match(stdout.read(), /Usage:/);
  assert.equal(stderr.read(), "");
});
