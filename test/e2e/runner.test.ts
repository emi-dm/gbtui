// The runner end to end against a scripted fake gbench (test/fake/gbench).

import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { listHeartbeats } from "../../src/core/active.ts"
import { readEvents, eventsFile } from "../../src/core/events.ts"
import { RunActiveError } from "../../src/core/runner.ts"
import { createServices } from "../../src/core/services.ts"

const fake = fileURLToPath(new URL("../fake/gbench", import.meta.url))

function services(mode = "ok") {
  const root = mkdtempSync(join(tmpdir(), "gbtui-e2e-"))
  return createServices({
    ...process.env,
    GBTUI_HOME: join(root, "config"),
    GBTUI_CACHE: join(root, "cache"),
    GBTUI_DATA: join(root, "data"),
    GBTUI_GBENCH: fake,
    FAKE_GBENCH_MODE: mode,
    OPENAI_API_KEY: "sk-test-secret-123456",
    GBTUI_NO_NOTIFY: "1",
  })
}

const endpoint = { name: "lfm3", baseUrl: "http://127.0.0.1:11434/v1", model: "lfm3:1.7b-nvfp4", tokenizer: "LiquidAI/LFM3-1.7B" }

test("a successful eval run: progress, artifacts, gbtui.json, events, heartbeat", async () => {
  const svc = services()
  const handle = await svc.runner.start({ endpoint, mode: { kind: "evals", suites: ["gsm8k", "gpqa_diamond"], maxOutputTokens: 64, limit: 4 }, origin: "cli", runtime: "host" })
  let sawBar = false
  handle.on("progress", (p) => {
    if (p.suiteTotal === 4) sawBar = true
  })
  const r = await handle.done
  assert.equal(r.meta.status, "ok", handle.lines.join("\n"))
  assert.equal(r.exit.outcome, "ok")
  assert.ok(sawBar, "tqdm bars split on \\r were parsed")
  assert.equal(handle.progress.done, 2)
  assert.equal(handle.fraction, 1)
  assert.deepEqual(r.artifacts?.evals.map((e) => e.suite).sort(), ["gpqa_diamond", "gsm8k"])
  assert.equal(r.artifacts?.evals[0]?.accuracy, 75)
  const meta = JSON.parse(readFileSync(join(handle.runDir, "gbtui.json"), "utf8"))
  assert.equal(meta.status, "ok")
  assert.equal(meta.runtime, "host")
  assert.match(meta.command, /--evals gsm8k gpqa_diamond/)
  const log = readFileSync(join(handle.runDir, "gbtui.log"), "utf8")
  assert.ok(!log.includes("sk-test-secret-123456"))
  const { events } = readEvents(eventsFile(svc.config.paths.cache))
  assert.deepEqual(events.map((e) => e.event).filter((e) => e !== "progress"), ["run_started", "suite_started", "suite_started", "run_finished"])
  assert.equal(listHeartbeats(svc.config.paths.cache)[0]?.outcome, "ok")
})

test("a harness error (exit 2) is not a verdict", async () => {
  const svc = services("error")
  const handle = await svc.runner.start({ endpoint, mode: { kind: "evals", suites: ["gsm8k"], maxOutputTokens: 64 }, origin: "cli", runtime: "host" })
  const r = await handle.done
  assert.equal(r.meta.status, "harness_error")
  assert.equal(r.exit.isVerdict, false)
  assert.match(handle.progress.lastError ?? "", /produced no score/)
})

test("one run at a time; cancel stops the process group", async () => {
  const svc = services("slow")
  const a = await svc.runner.start({ endpoint, mode: { kind: "evals", suites: ["gsm8k", "aime"], maxOutputTokens: 64 }, origin: "tui", runtime: "host" })
  await assert.rejects(svc.runner.start({ endpoint, mode: { kind: "golden" }, origin: "cli", runtime: "host" }), RunActiveError)
  await new Promise((r) => setTimeout(r, 1200))
  await a.cancel(500)
  const r = await a.done
  assert.equal(r.meta.status, "cancelled")
  assert.ok(!existsSync(join(svc.config.paths.config, "run.lock")), "lock released")
})

test("runs started in the same second get distinct folders", async () => {
  const svc = services()
  const a = await svc.runner.plan({ endpoint, mode: { kind: "golden" }, origin: "cli", runtime: "host" })
  const { mkdirSync } = await import("node:fs")
  mkdirSync(a.runDir, { recursive: true })
  const b = await svc.runner.plan({ endpoint, mode: { kind: "golden" }, origin: "cli", runtime: "host" })
  assert.notEqual(a.runDir, b.runDir)
})

test("a batch queues: the second job waits for the run lock, then runs", async () => {
  const { spawnSync } = await import("node:child_process")
  const svc = services("slow")
  const env = { ...svc.env }
  const main = fileURLToPath(new URL("../../src/main.ts", import.meta.url))
  const gbt = (...args: string[]) => spawnSync(process.execPath, [main, ...args], { env, encoding: "utf8" })
  await svc.config.upsertEndpoint({ ...endpoint, name: "a" }, true)
  await svc.config.upsertEndpoint({ ...endpoint, name: "b" })
  await svc.config.upsertEndpoint({ ...endpoint, name: "c" })
  const r = JSON.parse(gbt("run", "--endpoint", "a,b,c", "--evals", "gsm8k", "--max-output-tokens", "64", "--json").stdout)
  const ids: string[] = r.data.batch.map((j: { job_id: string }) => j.job_id)
  assert.equal(ids.length, 3)
  const runs: string[] = []
  for (const id of ids) {
    const w = JSON.parse(gbt("wait", id, "--timeout", "90", "--json").stdout)
    assert.equal(w.data.status, "done", JSON.stringify(w))
    runs.push(w.data.run_id)
  }
  // First in, first out: run folders are named by start time.
  assert.deepEqual([...runs].sort(), runs, `ran out of order: ${runs.join(", ")}`)
})
