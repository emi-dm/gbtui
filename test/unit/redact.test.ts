import { test } from "node:test"
import assert from "node:assert/strict"
import { createRedactor, isSecretName, REDACTED } from "../../src/gbench/redact.ts"
import { diagnoseBrokenInstall, gbenchEnv } from "../../src/gbench/locate.ts"

const env = {
  OPENAI_API_KEY: "sk-live-abcdef123456",
  MY_SERVICE_TOKEN: "tok_9f8e7d6c5b4a",
  GEMINI_API_KEYS: "key-one-11111111,key-two-22222222",
  SHORT_TOKEN: "abc",
  OTHER: "not secret at all",
  DB_URL: "postgres://user:hunter2hunter2@db:5432/x",
  HF_TOKEN_PATH: "/nonexistent",
}

test("secret names follow the list and the suffix rule", () => {
  assert.ok(isSecretName("OPENAI_API_KEY"))
  assert.ok(isSecretName("FOO_ACCESS_KEY"))
  assert.ok(!isSecretName("HF_HOME"))
})

test("values are hidden raw, per part, url-encoded and in URLs", () => {
  const r = createRedactor(env)
  const line = "auth sk-live-abcdef123456 / key-two-22222222 / tok_9f8e7d6c5b4a / postgres://user:hunter2hunter2@db / abc / not secret at all"
  const out = r.text(line)
  assert.ok(!out.includes("sk-live"), out)
  assert.ok(!out.includes("key-two"), out)
  assert.ok(!out.includes("hunter2"), out)
  assert.ok(out.includes(" abc "), "short values are not secrets")
  assert.ok(out.includes("not secret at all"))
  assert.equal(r.text("q=sk-live-abcdef123456"), `q=${REDACTED}`)
})

test("json is walked, keys included", () => {
  const r = createRedactor(env)
  const out = r.json({ a: ["sk-live-abcdef123456"], "tok_9f8e7d6c5b4a": 1, n: 3 })
  assert.deepEqual(out, { a: [REDACTED], [REDACTED]: 1, n: 3 })
})

test("child env is unbuffered and drops web tokens", () => {
  const e = gbenchEnv({ GBENCH_WEB_TOKEN: "x", PATH: "/bin" }, { GBENCH_SANDBOX: "required" })
  assert.equal(e.PYTHONUNBUFFERED, "1")
  assert.equal(e.GBENCH_WEB_TOKEN, undefined)
  assert.equal(e.GBENCH_SANDBOX, "required")
})

test("a broken uv venv is diagnosed", () => {
  assert.match(diagnoseBrokenInstall("ModuleNotFoundError: No module named 'gbench'") ?? "", /--managed-python/)
  assert.equal(diagnoseBrokenInstall("all good"), undefined)
})
