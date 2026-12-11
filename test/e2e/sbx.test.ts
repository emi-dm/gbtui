// The sbx runtime end to end against a fake `sbx` CLI (test/fake/sbx) that
// follows Docker Sandboxes' documented syntax but runs commands locally.

import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { createServices } from "../../src/core/services.ts"

const fakeDir = fileURLToPath(new URL("../fake/", import.meta.url))

function setup(mode = "ok") {
  const root = mkdtempSync(join(tmpdir(), "gbtui-sbx-"))
  const bin = join(root, "bin")
  mkdirSync(bin)
  symlinkSync(join(fakeDir, "sbx"), join(bin, "sbx"))
  symlinkSync(join(fakeDir, "gbench"), join(bin, "gbench"))
  symlinkSync(join(fakeDir, "bwrap"), join(bin, "bwrap"))
  const log = join(root, "sbx.log")
  const svc = createServices({
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    GBTUI_HOME: join(root, "c"), GBTUI_CACHE: join(root, "k"), GBTUI_DATA: join(root, "d"),
    GBTUI_GBENCH: join(fakeDir, "gbench"), GBTUI_NO_NOTIFY: "1",
    FAKE_SBX_LOG: log, FAKE_GBENCH_MODE: mode, OPENAI_API_KEY: "sk-sbx-secret-123456",
  })
  // The runner spawns `sbx` from PATH; make this process see the fake too.
  process.env.PATH = `${bin}:${process.env.PATH ?? ""}`
  process.env.FAKE_SBX_LOG = log
  process.env.FAKE_GBENCH_MODE = mode
  return { svc, log }
}

const endpoint = { name: "lfm3", baseUrl: "http://localhost:11434/v1", model: "lfm3:1.7b-nvfp4", tokenizer: "LiquidAI/LFM3-1.7B" }

test("probe, run, workspace, secrets by name, loopback → host gateway", async () => {
  const { svc, log } = setup()
  const st = (await svc.probe(["sbx"], true)).sbx
  assert.equal(st?.available, true)
  assert.deepEqual(st?.canRun, { http: true, linux: true, docker: true, special: false })
  const h = await svc.runner.start({ endpoint, mode: { kind: "evals", suites: ["cruxeval"], maxOutputTokens: 64 }, origin: "cli", runtime: "sbx" })
  const r = await h.done
  assert.equal(r.meta.status, "ok", h.lines.join("\n"))
  assert.equal(r.meta.runtime, "sbx")
  const calls = readFileSync(log, "utf8")
  const run = calls.split("\n").find((l) => l.includes(" exec -w "))
  assert.ok(run, calls)
  assert.ok(run.includes(`-w ${svc.config.resultsDir}`), "the results folder is the sandbox workspace")
  assert.ok(run.includes("-e OPENAI_API_KEY "), "secret forwarded by name")
  assert.ok(!calls.includes("sk-sbx-secret"), "secret value never on a command line")
  assert.ok(run.includes("--remote-endpoint http://host.docker.internal:11434/v1"), "loopback rewritten for the microVM")
})

test("cancel stops gbench inside the sandbox; a missing sandbox is reported", async () => {
  const { svc, log } = setup("slow")
  const h = await svc.runner.start({ endpoint, mode: { kind: "evals", suites: ["cruxeval", "lcb"], maxOutputTokens: 64 }, origin: "cli", runtime: "sbx" })
  await new Promise((res) => setTimeout(res, 1200))
  await h.cancel(500)
  const r = await h.done
  assert.equal(r.meta.status, "cancelled")
  const calls = readFileSync(log, "utf8")
  assert.match(calls, /exec gbtui-runner sh -c p=\$\(cat/, "cancel signals the recorded PID")
  assert.ok(!/pkill/.test(calls), "never a pattern kill")
  await svc.config.update((s) => {
    s.sbx.name = "does-not-exist"
  })
  const svc2 = createServices({ ...svc.env })
  process.env.FAKE_SBX_STATE = "missing"
  const st = (await svc2.probe(["sbx"], true)).sbx
  assert.equal(st?.available, false)
  assert.match(st?.reason ?? "", /does not exist/)
  process.env.FAKE_SBX_STATE = "stopped"
  process.env.FAKE_SBX_NAME = "does-not-exist"
  const before = readFileSync(log, "utf8").split("\n").filter((l) => l.includes(" exec ")).length
  const stopped = (await createServices({ ...svc.env }).probe(["sbx"], true)).sbx
  assert.equal(stopped?.available, true)
  assert.match(stopped?.reason ?? "", /stopped/)
  const after = readFileSync(log, "utf8").split("\n").filter((l) => l.includes(" exec ")).length
  assert.equal(after, before, "probing a stopped sandbox never runs exec (which would boot it)")
  delete process.env.FAKE_SBX_STATE
  delete process.env.FAKE_SBX_NAME
})

test("setup: creates the sandbox, adds ONE sandbox-scoped network rule, skips an installed gbench", async () => {
  const { svc, log } = setup()
  process.env.FAKE_SBX_STATE = "missing"
  const sbx = svc.runtimes.sbx as import("../../src/runtime/sbx.ts").SbxRuntime
  const lines: string[] = []
  const r = await sbx.setup({ spec: "gbench==0.6.0", endpointUrls: ["http://127.0.0.1:11434/v1", "https://api.example.com/v1"], onLine: (l) => lines.push(l) })
  delete process.env.FAKE_SBX_STATE
  assert.equal(r.created, true)
  assert.equal(r.installed, false, lines.join("\n"))
  const calls = readFileSync(log, "utf8")
  assert.match(calls, /create shell .* --name gbtui-runner/)
  const policy = calls.split("\n").filter((l) => l.includes(" policy allow network "))
  assert.equal(policy.length, 1)
  assert.ok(policy[0]!.includes("--sandbox gbtui-runner"), "never a global rule")
  for (const h of ["huggingface.co", "**.hf.co", "pypi.org", "localhost:11434", "api.example.com"]) assert.ok(policy[0]!.includes(h), h)
  // A later run against the same endpoints adds nothing; a new one is allowed first.
  await sbx.prepare({ endpointUrls: ["http://127.0.0.1:11434/v1"], log: () => {} })
  await sbx.prepare({ endpointUrls: ["http://10.0.0.5:8000/v1"], log: () => {} })
  const again = readFileSync(log, "utf8").split("\n").filter((l) => l.includes(" policy allow network "))
  assert.equal(again.length, 2)
  assert.match(again[1]!, /--sandbox gbtui-runner 10\.0\.0\.5:8000$/)
})
