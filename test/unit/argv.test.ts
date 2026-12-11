import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createCapabilities } from "../../src/gbench/capabilities.ts"
import { buildArgv, formatCommand, InvalidSpecError, UnsupportedFlagError, type RunSpec } from "../../src/gbench/argv.ts"
import { interpretExit } from "../../src/gbench/exit.ts"

const fx = (f: string) => readFileSync(new URL(`../fixtures/gbench-0.6.0/${f}`, import.meta.url), "utf8")
const caps = createCapabilities(fx("version.txt"), fx("help.txt"))

const endpoint = {
  baseUrl: "http://host.docker.internal:11434/v1",
  model: "lfm3:1.7b-nvfp4",
  tokenizer: "LiquidAI/LFM3-1.7B",
}

test("an eval run builds the same argv the real fixture run used", () => {
  const spec: RunSpec = {
    endpoint,
    resultsDir: "/r",
    mode: { kind: "evals", suites: ["gsm8k"], maxOutputTokens: 1024, limit: 2 },
  }
  assert.deepEqual(buildArgv(spec, caps), [
    "--remote-endpoint", "http://host.docker.internal:11434/v1",
    "--models", "lfm3:1.7b-nvfp4",
    "--tokenizer", "LiquidAI/LFM3-1.7B",
    "--results-dir", "/r",
    "--evals-only", "--evals", "gsm8k",
    "--max-output-tokens", "1024",
    "--eval-limit", "2",
  ])
})

test("golden, personal and preflight modes", () => {
  const base = { endpoint, resultsDir: "/r" }
  assert.ok(buildArgv({ ...base, mode: { kind: "golden", tasks: ["math_canonical"] } }, caps).join(" ").includes("--golden-only --golden-tasks math_canonical"))
  assert.ok(buildArgv({ ...base, mode: { kind: "performance", profile: "personal" } }, caps).includes("--personal"))
  const pre = buildArgv({ ...base, mode: { kind: "preflight", suites: [], maxOutputTokens: 512 } }, caps)
  assert.ok(pre.join(" ").includes("--evals all --max-output-tokens 512 --preflight"))
})

test("a flag the installed gbench lacks fails with a typed error", () => {
  const old = { ...caps, flags: caps.flags.filter((f) => f.name !== "--eval-limit") }
  assert.throws(
    () => buildArgv({ endpoint, resultsDir: "/r", mode: { kind: "evals", suites: ["gsm8k"], maxOutputTokens: 8, limit: 1 } }, old),
    (e: unknown) => e instanceof UnsupportedFlagError && e.flag === "--eval-limit" && e.version === "0.6.0",
  )
})

test("invalid specs are refused before gbench runs", () => {
  assert.throws(() => buildArgv({ endpoint: { ...endpoint, tokenizer: undefined }, resultsDir: "/r", mode: { kind: "golden" } }, caps), InvalidSpecError)
  assert.throws(() => buildArgv({ endpoint, resultsDir: "/r", mode: { kind: "evals", suites: [], maxOutputTokens: 8 } }, caps), InvalidSpecError)
})

test("tags are cleaned and negative values use --flag=value", () => {
  const argv = buildArgv({ endpoint, resultsDir: "/r", tags: { "quant": "nv fp4!" }, mode: { kind: "evals", suites: ["gsm8k"], maxOutputTokens: 8, temperature: -1 } }, caps)
  assert.ok(argv.includes("quant:nv-fp4-"))
  assert.ok(argv.includes("--temperature=-1"))
})

test("command preview quotes only what needs quoting", () => {
  assert.equal(formatCommand(["--models", "a b", "--x"]), "gbench --models 'a b' --x")
})

test("exit codes follow gbench's contract", () => {
  assert.equal(interpretExit(0).outcome, "ok")
  assert.equal(interpretExit(1).outcome, "verdict_failed")
  assert.equal(interpretExit(2).isVerdict, false)
  assert.equal(interpretExit(null, "SIGTERM").outcome, "cancelled")
  assert.equal(interpretExit(2, null, true).outcome, "cancelled")
})
