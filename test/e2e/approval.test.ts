// Approvals end to end: "you observe, agents execute". With the policy on, a
// run an agent starts waits for a person; the agent cannot approve it itself;
// a person approves it (CLI or the TUI's Approvals screen) or denies it.
// gbt runs as a process (agent vs person told apart by the environment, as in
// real use); gbench is the scripted fake.

import { test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { createServices } from "../../src/core/services.ts"
import { Jobs } from "../../src/core/jobs.ts"

const MAIN = fileURLToPath(new URL("../../src/main.ts", import.meta.url))
const fake = fileURLToPath(new URL("../fake/gbench", import.meta.url))

function setup() {
  const root = mkdtempSync(join(tmpdir(), "gbtui-approval-"))
  // A person's shell: no coding-agent markers at all.
  const human: NodeJS.ProcessEnv = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|LANG)$/.test(k))),
    GBTUI_HOME: join(root, "config"), GBTUI_CACHE: join(root, "cache"), GBTUI_DATA: join(root, "data"),
    GBTUI_GBENCH: fake, FAKE_GBENCH_MODE: "ok", GBTUI_NO_NOTIFY: "1", NO_COLOR: "1", USER: "ana",
  }
  const agent: NodeJS.ProcessEnv = { ...human, GBTUI_AGENT: "test-agent" }
  return { root, human, agent }
}

function gbt(env: NodeJS.ProcessEnv, ...args: string[]): Promise<{ code: number; out: any }> {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [MAIN, ...args, "--json"], { env, stdio: ["ignore", "pipe", "pipe"] })
    let o = ""
    c.stdout.on("data", (d) => (o += d))
    c.on("close", (code) => resolve({ code: code ?? -1, out: JSON.parse(o || "null") }))
  })
}

const RUN = ["run", "--endpoint", "lfm3", "--evals", "gsm8k", "--eval-limit", "2", "--max-output-tokens", "64", "--runtime", "host", "--skip-infra-check", "--background"]

async function prepare() {
  const s = setup()
  const svc = createServices(s.human)
  await svc.config.upsertEndpoint({ name: "lfm3", baseUrl: "http://127.0.0.1:11434/v1", model: "lfm3:1.7b-nvfp4", tokenizer: "LiquidAI/LFM3-1.7B" }, true)
  assert.equal((await gbt(s.human, "policy", "--init")).code, 0)
  const r = await gbt(s.agent, ...RUN)
  assert.equal(r.code, 2)
  assert.equal(r.out.error.code, "approval_required")
  const job = r.out.error.data.job_id as string
  assert.equal(r.out.error.data.status, "pending_approval")
  assert.equal(r.out.error.data.agent, "test-agent")
  return { ...s, svc, job }
}

test("an agent's run waits for a person, and the agent cannot approve it itself", async () => {
  const { agent, human, job } = await prepare()
  const self = await gbt(agent, "approve", job)
  assert.equal(self.code, 2)
  assert.equal(self.out.error.code, "human_required")
  assert.equal((await gbt(human, "status", job)).out.data.job.status, "pending_approval", "still waiting")

  const ok = await gbt(human, "approve", job, "--note", "go")
  assert.equal(ok.out.data.approval.decision, "approved")
  assert.equal(ok.out.data.approval.by, "ana")
  const done = await gbt(agent, "wait", job, "--timeout", "120")
  assert.equal(done.code, 0, JSON.stringify(done.out))
  assert.equal(done.out.data.status, "done")
  assert.ok(done.out.data.run_id, "the approved job ran")
})

test("a person denies: the job never runs and the agent's wait reports it", async () => {
  const { agent, human, job } = await prepare()
  const no = await gbt(human, "deny", job, "--note", "not now")
  assert.equal(no.out.data.status, "denied")
  const w = await gbt(agent, "wait", job, "--timeout", "10")
  assert.equal(w.code, 2)
  assert.equal(w.out.data.status, "denied")
  assert.equal(w.out.data.run_id, undefined)
})

test("an agent may deny its own job (it only stops it), recorded under its name", async () => {
  const { agent, job } = await prepare()
  const no = await gbt(agent, "deny", job)
  assert.equal(no.out.data.status, "denied")
  assert.equal(no.out.data.approval.by, "agent:test-agent")
})

test("the TUI's Approvals screen: y approves the selected job and it runs", async () => {
  const { svc, job } = await prepare()
  const { renderHeadless } = await import("../../src/ui/app.ts")
  const { screens } = await import("../../src/ui/screens/index.ts")
  const { app, ui } = await renderHeadless(svc, { columns: 140, rows: 30 })
  ui.push(await screens.jobs!())
  app.advance(300)
  await app.settle()
  assert.ok(app.screen().join("\n").includes(job.slice(0, 20)), "the pending job is listed")
  const screen = ui.stack.at(-1)
  screen?.keys?.({ name: "char", text: "y" } as never, ui, app.frame as never)
  const jobs = new Jobs(svc.config.paths.cache)
  assert.equal(jobs.get(job)?.approval?.decision, "approved")
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline && jobs.get(job)?.status !== "done") await new Promise((r) => setTimeout(r, 300))
  assert.equal(jobs.get(job)?.status, "done", jobs.get(job)?.error ?? "")
})
