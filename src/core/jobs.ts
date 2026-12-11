// Background jobs, human approval and idempotency.
//
// `gbt run --background` writes a job record and re-executes gbt as a detached
// worker (`gbt job-worker <id>`), so an agent's shell can exit while gbench
// runs. When the policy asks for it, the job waits in `pending_approval` until a
// person approves it (TUI Approvals screen or `gbt approve <id>`).

import { fileURLToPath } from "node:url"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, openSync, readdirSync } from "node:fs"
import { join } from "node:path"
import type { RunMode } from "../gbench/argv.ts"
import type { RuntimePreference } from "../runtime/select.ts"
import { classOf } from "../runtime/requirements.ts"
import { emitEvent } from "./events.ts"
import { readJsonFile, writeJsonAtomic } from "./fsx.ts"
import { pidAlive, withLock } from "./lock.ts"
import type { Origin, ReasoningOptions } from "./runner.ts"

export type JobStatus = "pending_approval" | "queued" | "running" | "done" | "failed" | "cancelled" | "denied"

export interface JobSpec {
  endpoint: string
  mode: RunMode
  runtime?: RuntimePreference
  tags?: Record<string, string>
  skipExisting?: boolean
  /** Reasoning budget / end message for this run (else the endpoint's). */
  reasoning?: ReasoningOptions
}

export interface Approval {
  required: boolean
  reasons: string[]
  decision?: "approved" | "denied"
  decided_at?: string
  by?: string
  note?: string
}

export interface Job {
  job_id: string
  kind: "run"
  origin: Origin
  agent?: string
  status: JobStatus
  spec: JobSpec
  created_at: string
  updated_at: string
  pid?: number
  run_id?: string
  run_dir?: string
  exit_code?: number | null
  outcome?: string
  error?: string
  approval?: Approval
  idempotency_key?: string
  log: string
}

export interface Policy {
  enabled: boolean
  require_approval_for_origins: Origin[]
  require_approval_for_runtimes: string[]
  require_approval_for_suite_classes: string[]
  require_approval_for_suites: string[]
  blocked_suites: string[]
}

export const DEFAULT_POLICY: Policy = {
  enabled: true,
  require_approval_for_origins: ["agent"],
  require_approval_for_runtimes: [],
  require_approval_for_suite_classes: ["docker", "special"],
  require_approval_for_suites: [],
  blocked_suites: [],
}

export function policyPath(configDir: string): string {
  return join(configDir, "policy.json")
}

/** No policy file → no approvals (the user opts in with `gbt policy init`). */
export function loadPolicy(configDir: string): Policy {
  const raw = readJsonFile<Partial<Policy>>(policyPath(configDir))
  if (!raw) return { ...DEFAULT_POLICY, enabled: false }
  return { ...DEFAULT_POLICY, ...raw, enabled: raw.enabled !== false }
}

export interface PolicyDecision {
  blocked: string[]
  requiresApproval: boolean
  reasons: string[]
}

export function evaluatePolicy(policy: Policy, spec: JobSpec, origin: Origin, runtime?: string): PolicyDecision {
  if (!policy.enabled) return { blocked: [], requiresApproval: false, reasons: [] }
  const suites = spec.mode.kind === "evals" || spec.mode.kind === "preflight" ? spec.mode.suites : []
  const blocked = suites.filter((s) => policy.blocked_suites.includes(s))
  const reasons: string[] = []
  if (policy.require_approval_for_origins.includes(origin)) reasons.push(`runs started by ${origin} need approval`)
  if (runtime && policy.require_approval_for_runtimes.includes(runtime)) reasons.push(`runtime ${runtime} needs approval`)
  for (const s of suites) {
    if (policy.require_approval_for_suites.includes(s)) reasons.push(`${s} needs approval`)
    else if (policy.require_approval_for_suite_classes.includes(classOf(s))) reasons.push(`${s} executes in ${classOf(s)} containers`)
  }
  if (spec.mode.kind === "quality" && policy.require_approval_for_suite_classes.includes("docker")) reasons.push("--quality runs Docker containers")
  return { blocked, requiresApproval: reasons.length > 0, reasons }
}

let lastCreated = 0

/** Queue order: older first; equal times break by id so every worker agrees. */
export function runsBefore(a: Job, b: Job): boolean {
  return a.created_at < b.created_at || (a.created_at === b.created_at && a.job_id < b.job_id)
}

/** How to re-run this gbt: `node <script>` under Node, the binary itself when native. */
/**
 * How to start gbtui again (job workers): its own entry point, found from this
 * module (src/core → src/main.ts, dist/core → dist/main.js) so it does not
 * depend on which script loaded gbtui (a test, another tool). A native
 * executable has no script: nothing to add.
 */
export function selfArgs(): string[] {
  try {
    const here = import.meta.url
    const main = fileURLToPath(new URL(here.endsWith(".ts") ? "../main.ts" : "../main.js", here))
    if (existsSync(main)) return [main]
  } catch {
    // not a file URL (native build)
  }
  const script = process.argv[1]
  return script && /\.(ts|js|mjs)$/.test(script) ? [script] : []
}

export class Jobs {
  readonly dir: string
  private readonly cacheDir: string
  constructor(cacheDir: string) {
    this.cacheDir = cacheDir
    this.dir = join(cacheDir, "jobs")
    mkdirSync(this.dir, { recursive: true })
  }

  private path(id: string): string {
    return join(this.dir, `${id}.json`)
  }

  get(id: string): Job | undefined {
    return readJsonFile<Job>(this.path(id))
  }

  save(job: Job): Job {
    job.updated_at = new Date().toISOString()
    writeJsonAtomic(this.path(job.job_id), job)
    return job
  }

  update(id: string, patch: Partial<Job>): Job | undefined {
    const j = this.get(id)
    return j ? this.save({ ...j, ...patch }) : undefined
  }

  /** All jobs, newest first; a "running" job whose worker died is marked failed. */
  list(): Job[] {
    const jobs: Job[] = []
    for (const f of readdirSync(this.dir)) {
      if (!f.endsWith(".json")) continue
      const j = readJsonFile<Job>(join(this.dir, f))
      if (!j) continue
      if ((j.status === "running" || j.status === "queued") && j.pid && !pidAlive(j.pid)) {
        j.status = "failed"
        j.error = j.error ?? "worker exited unexpectedly"
        this.save(j)
      }
      jobs.push(j)
    }
    return jobs.sort((a, b) => b.created_at.localeCompare(a.created_at))
  }

  pendingApprovals(): Job[] {
    return this.list().filter((j) => j.status === "pending_approval")
  }

  /** Same key → same job (an agent retrying never starts a second run). */
  async byIdempotencyKey(key: string): Promise<Job | undefined> {
    const idx = readJsonFile<Record<string, string>>(join(this.cacheDir, "idempotency.json")) ?? {}
    const id = idx[key]
    return id ? this.get(id) : undefined
  }

  async rememberKey(key: string, jobId: string): Promise<void> {
    const p = join(this.cacheDir, "idempotency.json")
    await withLock(`${p}.lock`, () => {
      const idx = readJsonFile<Record<string, string>>(p) ?? {}
      idx[key] = jobId
      const keys = Object.keys(idx)
      for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete idx[k]
      writeJsonAtomic(p, idx)
    })
  }

  create(spec: JobSpec, origin: Origin, approval: Approval | undefined, idempotencyKey?: string, agent?: string): Job {
    const id = `job_${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}_${Math.random().toString(36).slice(2, 7)}`
    // Strictly increasing creation times, so a batch made in one loop keeps its order.
    let at = Date.now()
    if (at <= lastCreated) at = lastCreated + 1
    lastCreated = at
    const now = new Date(at).toISOString()
    const job: Job = {
      job_id: id,
      kind: "run",
      origin,
      agent,
      status: approval?.required ? "pending_approval" : "queued",
      spec,
      created_at: now,
      updated_at: now,
      approval,
      idempotency_key: idempotencyKey,
      log: join(this.dir, `${id}.log`),
    }
    this.save(job)
    emitEvent(this.cacheDir, { event: approval?.required ? "approval_requested" : "job_started", origin, agent, job_id: id, reasons: approval?.reasons, endpoint: spec.endpoint, kind: spec.mode.kind })
    return job
  }

  decide(id: string, decision: "approved" | "denied", by: string, note?: string): Job | undefined {
    const j = this.get(id)
    if (!j || j.status !== "pending_approval") return j
    j.approval = { ...(j.approval ?? { required: true, reasons: [] }), decision, decided_at: new Date().toISOString(), by, note }
    j.status = decision === "approved" ? "queued" : "denied"
    this.save(j)
    emitEvent(this.cacheDir, { event: decision === "approved" ? "approval_granted" : "approval_denied", origin: "cli", job_id: id, by, note })
    return j
  }

  /** Starts the detached worker process for a queued job. */
  launchWorker(id: string, env: NodeJS.ProcessEnv = process.env): number | undefined {
    const j = this.get(id)
    if (!j || j.status !== "queued") return undefined
    const out = openSync(j.log, "a")
    const child = spawn(process.execPath, [...selfArgs(), "job-worker", id], { detached: true, stdio: ["ignore", out, out], env: { ...env, GBTUI_JOB_ID: id } })
    child.unref()
    this.update(id, { pid: child.pid })
    return child.pid
  }

  cancel(id: string): Job | undefined {
    const j = this.get(id)
    if (!j) return undefined
    if (j.status === "pending_approval" || j.status === "queued") {
      emitEvent(this.cacheDir, { event: "job_cancelled", origin: "cli", job_id: id })
      return this.update(id, { status: "cancelled" })
    }
    if (j.status === "running" && j.pid && pidAlive(j.pid)) {
      // The worker traps SIGTERM and cancels its gbench process group.
      process.kill(j.pid, "SIGTERM")
      emitEvent(this.cacheDir, { event: "job_cancelled", origin: "cli", job_id: id })
    }
    return this.get(id)
  }
}
