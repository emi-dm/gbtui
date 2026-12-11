// Runs gbench for one spec, in the chosen runtime, and reports what happens.
// The TUI uses it in-process; `gbt run` uses it in the foreground or from a
// detached background job. Every instance writes the same heartbeat and events,
// so all of them can watch every run.

import { spawn, type ChildProcess } from "node:child_process"
import { EventEmitter } from "node:events"
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, type WriteStream } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import { buildArgv, formatCommand, type RunMode, type RunSpec } from "../gbench/argv.ts"
import { readRun, type RunArtifacts } from "../gbench/artifacts.ts"
import type { Catalog } from "../gbench/catalog.ts"
import type { GbenchClient } from "../gbench/client.ts"
import { interpretExit, type ExitInfo } from "../gbench/exit.ts"
import { gbenchEnv } from "../gbench/locate.ts"
import { applyDirCounts, feedLine, fraction, initialProgress, scanRunDir, type Pillar, type ProgressState } from "../gbench/progress.ts"
import { createRedactor, type Redactor } from "../gbench/redact.ts"
import { needsOf, type Needs } from "../runtime/requirements.ts"
import { selectRuntime, type RuntimePreference, type Selection } from "../runtime/select.ts"
import type { Launch, Runtime, RuntimeId, RuntimeStatus } from "../runtime/types.ts"
import { removeHeartbeat, writeHeartbeat, type Heartbeat } from "./active.ts"
import type { Config, Endpoint } from "./config.ts"
import { emitEvent } from "./events.ts"
import { writeJsonAtomic } from "./fsx.ts"
import { tryLock, type LockInfo } from "./lock.ts"
import { notifyFinished, runHook } from "./notify.ts"
import { startLlamaServer } from "./endpoints/local.ts"
import { DEFAULT_END_MESSAGE, startAdapter, type Adapter, type AdapterStats } from "./adapter.ts"

export type Origin = "tui" | "cli" | "agent" | "job"

export interface RunRequest {
  endpoint: Endpoint
  mode: RunMode
  runtime?: RuntimePreference
  origin: Origin
  /** Coding agent that asked for the run (claude-code, codex, …). */
  agent?: string
  jobId?: string
  tags?: Record<string, string>
  skipExisting?: boolean
  /** Overrides the endpoint's reasoning budget / end message for this run. */
  reasoning?: ReasoningOptions
}

export interface ReasoningOptions {
  /** Reasoning tokens per reply (only with thinking on); 0 = no limit. */
  budget?: number
  endMessage?: string
}

/** What gbtui's endpoint adapter does in a run (undefined: gbench talks to the endpoint directly). */
export interface AdapterPlan {
  port: number
  upstream: string
  budget?: number
  endMessage?: string
  ollamaThinkingFix: boolean
}

/** Metadata gbtui keeps next to gbench's own files (`<run_dir>/gbtui.json`). */
export interface RunMeta {
  run_id: string
  status: "running" | "ok" | "verdict_failed" | "harness_error" | "cancelled" | "failed_to_start"
  outcome_label?: string
  exit_code?: number | null
  origin: Origin
  agent?: string
  job_id?: string
  runtime: RuntimeId
  runtime_reason: string
  runtime_warnings: string[]
  gbench_version: string
  command: string
  endpoint: { name: string; base_url: string; model: string; tokenizer?: string; quant?: string; provider?: string }
  mode: RunMode
  started: string
  finished?: string
  elapsed_s?: number
  result_dir?: string
  notes?: string
  tags?: string[]
  valid?: boolean
  invalid_reason?: string
  archived?: boolean
  /** gbtui's endpoint adapter, when the run went through it. */
  adapter?: { budget?: number; end_message?: string; ollama_thinking_fix: boolean; stats?: AdapterStats }
}

/** First clause of gbench's INFRA REQUIRED reason, plus the image to build when it names one. */
export function shortReason(reason: string): string {
  const image = reason.match(/docker build -t (\S+)/)?.[1]
  const first = reason.split(/(?<=[.:])\s/)[0]?.replace(/[:.]$/, "") ?? reason
  const short = first.length > 110 ? `${first.slice(0, 107)}…` : first
  return image ? `image ${image} is not built (gbench never pulls it; build it from the gbench repo)` : short
}

/** Decides whether a run needs the endpoint adapter, and what it does. */
export function adapterPlanFor(req: RunRequest, settings: Config["settings"]): AdapterPlan | undefined {
  const mode = req.mode
  // Performance numbers must be the server's own: never proxy them.
  if (mode.kind === "performance") return undefined
  const thinking = mode.kind === "evals" && mode.thinking === true
  const rawBudget = req.reasoning?.budget ?? req.endpoint.reasoningBudget
  const budget = thinking && rawBudget && rawBudget > 0 ? Math.floor(rawBudget) : undefined
  // Only reasoning models need it (and every adapter run gets its own scaffold_id: gbench pins the endpoint URL).
  const reasons = !req.endpoint.capabilities || req.endpoint.capabilities.includes("thinking")
  const ollamaThinkingFix = (settings.adapter?.ollamaThinkingFix ?? true) && req.endpoint.provider === "ollama" && !thinking && reasons
  if (!budget && !ollamaThinkingFix) return undefined
  const endMessage = budget ? (req.reasoning?.endMessage ?? req.endpoint.reasoningEndMessage ?? DEFAULT_END_MESSAGE) : undefined
  return { port: settings.adapter?.port ?? 11439, upstream: req.endpoint.baseUrl, budget, endMessage, ollamaThinkingFix }
}

export class RunActiveError extends Error {
  readonly holder: LockInfo
  constructor(holder: LockInfo) {
    super(`another run is active (${holder.label ?? "unknown"}, pid ${holder.pid})`)
    this.name = "RunActiveError"
    this.holder = holder
  }
}

export interface RunnerDeps {
  config: Config
  gbench: GbenchClient
  runtimes: Record<RuntimeId, Runtime>
  /** Cached runtime probes (probing docker/sbx takes seconds). */
  probe: (ids: RuntimeId[]) => Promise<Partial<Record<RuntimeId, RuntimeStatus>>>
  env?: NodeJS.ProcessEnv
}

const SECRET_ENV = ["OPENAI_API_KEY", "VLLM_API_KEY", "HF_TOKEN", "GEMINI_API_KEY", "GEMINI_API_KEYS"]
const MAX_LINES = 4000

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

export function makeRunId(endpoint: Endpoint, mode: RunMode, d = new Date()): string {
  const ep = endpoint.name.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 40)
  return `${stamp(d)}-${ep}-${mode.kind}`
}

export function suitesOf(mode: RunMode, catalog?: Catalog): string[] {
  if (mode.kind !== "evals" && mode.kind !== "preflight") return []
  const out: string[] = []
  for (const s of mode.suites) {
    if (s === "all") for (const c of catalog?.suites ?? []) if (c.inEvalsAll && !out.includes(c.name)) out.push(c.name)
    if (s !== "all" && !out.includes(s)) out.push(s)
  }
  return out
}

export function needsOfMode(mode: RunMode, catalog?: Catalog): Needs {
  if (mode.kind === "golden") return needsOf([], { golden: true, goldenTasks: mode.tasks })
  if (mode.kind === "quality") return needsOf([], { quality: true })
  return needsOf(suitesOf(mode, catalog))
}

function pillarOf(mode: RunMode): Pillar {
  return mode.kind === "evals" || mode.kind === "preflight" ? "evals" : mode.kind === "golden" ? "golden" : mode.kind === "quality" ? "quality" : "performance"
}

function plannedTotal(mode: RunMode, catalog?: Catalog): number | undefined {
  if (mode.kind === "evals") return suitesOf(mode, catalog).length || undefined
  if (mode.kind === "golden") return 1
  if (mode.kind === "quality") return 1
  return undefined
}

/** The gbench run directory inside gbtui's run folder (gbench adds a timestamp dir). */
export function findGbenchDir(runDir: string): string | undefined {
  if (existsSync(join(runDir, "metadata.json")) || existsSync(join(runDir, "summary.json"))) return runDir
  let best: { dir: string; mtime: number } | undefined
  try {
    for (const f of readdirSync(runDir)) {
      const d = join(runDir, f)
      try {
        if (!statSync(d).isDirectory()) continue
        const files = readdirSync(d)
        if (!files.some((x) => x === "metadata.json" || x === "summary.json" || x.startsWith("eval_"))) continue
        const mtime = statSync(d).mtimeMs
        if (!best || mtime > best.mtime) best = { dir: d, mtime }
      } catch {
        // skip unreadable entries
      }
    }
  } catch {
    return undefined
  }
  return best?.dir
}

export interface RunResult {
  meta: RunMeta
  exit: ExitInfo
  artifacts?: RunArtifacts
}

export class RunHandle extends EventEmitter {
  readonly runId: string
  readonly runDir: string
  readonly meta: RunMeta
  progress: ProgressState
  readonly lines: string[] = []
  readonly done: Promise<RunResult>
  private child?: ChildProcess
  private launch?: Launch
  private runtime?: Runtime
  private cancelled = false
  private resolveDone!: (r: RunResult) => void

  constructor(runId: string, runDir: string, meta: RunMeta, progress: ProgressState) {
    super()
    this.runId = runId
    this.runDir = runDir
    this.meta = meta
    this.progress = progress
    this.done = new Promise((res) => {
      this.resolveDone = res
    })
  }

  get fraction(): number | undefined {
    return fraction(this.progress)
  }

  /** TERM the whole process group, KILL after a grace period, then runtime cleanup. */
  async cancel(graceMs = 3000): Promise<void> {
    if (this.cancelled || !this.child?.pid) return
    this.cancelled = true
    const pid = this.child.pid
    const kill = (sig: NodeJS.Signals) => {
      try {
        process.kill(-pid, sig)
      } catch {
        // already gone
      }
    }
    kill("SIGTERM")
    const timer = setTimeout(() => kill("SIGKILL"), graceMs)
    timer.unref()
    if (this.launch && this.runtime) await this.runtime.cancel(this.launch)
  }

  /** @internal */
  attach(child: ChildProcess, launch: Launch, runtime: Runtime): void {
    this.child = child
    this.launch = launch
    this.runtime = runtime
  }

  /** @internal */
  get wasCancelled(): boolean {
    return this.cancelled
  }

  /** @internal */
  finish(r: RunResult): void {
    this.resolveDone(r)
    this.emit("exit", r)
  }
}

export class Runner {
  private readonly deps: RunnerDeps
  constructor(deps: RunnerDeps) {
    this.deps = deps
  }

  /** Works out runtime, argv and command preview without starting anything. */
  async plan(req: RunRequest): Promise<{ spec: RunSpec; argv: string[]; command: string; selection: Selection; runId: string; runDir: string; version: string; adapter?: AdapterPlan }> {
    const { config, gbench } = this.deps
    const info = await gbench.load()
    const needs = needsOfMode(req.mode, info.catalog)
    const pref = req.runtime ?? config.settings.runtime
    const ids: RuntimeId[] = pref === "auto" ? (needs.linux || needs.docker ? ["host", "sbx", "docker"] : ["host"]) : [pref]
    const selection = selectRuntime(pref, needs, await this.deps.probe(ids))
    const runtime = this.deps.runtimes[selection.runtime]
    // Two runs started in the same second must not share a folder.
    const baseId = makeRunId(req.endpoint, req.mode)
    let runId = baseId
    for (let n = 2; existsSync(join(config.resultsDir, runId)); n++) runId = `${baseId}-${n}`
    const runDir = join(config.resultsDir, runId)
    const ep = req.endpoint
    const adapter = adapterPlanFor(req, config.settings)
    const spec: RunSpec = {
      endpoint: {
        baseUrl: runtime.mapEndpoint(adapter ? `http://127.0.0.1:${adapter.port}/v1` : ep.baseUrl),
        model: ep.model,
        servedModelId: ep.servedModelId,
        tokenizer: ep.tokenizer,
        tokenizerTrustRemoteCode: ep.tokenizerTrustRemoteCode,
      },
      mode: req.mode,
      resultsDir: runDir,
      tags: { ...(ep.quant ? { quant: ep.quant } : {}), ...(adapter?.budget ? { reasoning_budget: String(adapter.budget) } : {}), gbtui_run: runId, ...req.tags },
      skipExisting: req.skipExisting,
    }
    const argv = buildArgv(spec, info.capabilities)
    return { spec, argv, command: formatCommand(argv), selection, runId, runDir, version: info.capabilities.version, adapter }
  }

  async start(req: RunRequest): Promise<RunHandle> {
    const { config, gbench } = this.deps
    const info = await gbench.load()
    const plan = await this.plan(req)
    const runtime = this.deps.runtimes[plan.selection.runtime]

    const lockPath = join(config.paths.config, "run.lock")
    mkdirSync(config.paths.config, { recursive: true })
    const lock = tryLock(lockPath, plan.runId)
    if ("holder" in lock) throw new RunActiveError(lock.holder)

    mkdirSync(plan.runDir, { recursive: true })
    const ep = req.endpoint
    const meta: RunMeta = {
      run_id: plan.runId,
      status: "running",
      origin: req.origin,
      agent: req.agent,
      job_id: req.jobId,
      runtime: plan.selection.runtime,
      runtime_reason: plan.selection.reason,
      runtime_warnings: plan.selection.warnings,
      gbench_version: plan.version,
      command: plan.command,
      endpoint: { name: ep.name, base_url: ep.baseUrl, model: ep.model, tokenizer: ep.tokenizer, quant: ep.quant, provider: ep.provider },
      mode: req.mode,
      started: new Date().toISOString(),
      ...(plan.adapter ? { adapter: { budget: plan.adapter.budget, end_message: plan.adapter.endMessage, ollama_thinking_fix: plan.adapter.ollamaThinkingFix } } : {}),
    }
    const metaPath = join(plan.runDir, "gbtui.json")
    writeJsonAtomic(metaPath, meta)

    const handle = new RunHandle(plan.runId, plan.runDir, meta, initialProgress(plannedTotal(req.mode, info.catalog), pillarOf(req.mode)))
    const baseEnv: NodeJS.ProcessEnv = { ...(this.deps.env ?? process.env) }
    if (ep.apiKeyEnv && baseEnv[ep.apiKeyEnv]) baseEnv.OPENAI_API_KEY = baseEnv[ep.apiKeyEnv]
    const redact: Redactor = createRedactor(baseEnv)
    const hfCache = baseEnv.HF_HOME ?? join(homedir(), ".cache", "huggingface")
    mkdirSync(hfCache, { recursive: true })
    const paths = [plan.runDir, hfCache]
    if (ep.tokenizer && isAbsolute(ep.tokenizer)) paths.push(ep.tokenizer)
    const launch = runtime.launch(
      {
        runId: plan.runId,
        argv: plan.argv,
        hostBin: info.install.bin,
        env: { ...config.settings.gbenchEnv },
        secretNames: SECRET_ENV.filter((k) => !!baseEnv[k]),
        paths,
      },
      baseEnv,
    )

    const cache = config.paths.cache
    const log: WriteStream = createWriteStream(join(plan.runDir, "gbtui.log"), { flags: "a" })
    log.write(`$ ${redact.text(plan.command)}\n# runtime: ${plan.selection.runtime} (${plan.selection.reason})\n`)
    for (const w of plan.selection.warnings) log.write(`# warning: ${w}\n`)

    const known = info.catalog.suites.map((s) => s.name)
    let lastBeat = 0
    let dirty = true
    const heartbeat = (force = false) => {
      const now = Date.now()
      if (!force && (!dirty || now - lastBeat < 350)) return
      lastBeat = now
      dirty = false
      const hb: Heartbeat = {
        run_id: plan.runId,
        job_id: req.jobId,
        origin: req.origin,
        agent: req.agent,
        pid: process.pid,
        child_pid: child.pid,
        runtime: plan.selection.runtime,
        runtime_reason: plan.selection.reason,
        endpoint: ep.name,
        model: ep.model,
        kind: req.mode.kind,
        suites: suitesOf(req.mode, info.catalog),
        run_dir: plan.runDir,
        result_dir: findGbenchDir(plan.runDir),
        started: meta.started,
        updated: new Date().toISOString(),
        finished: meta.finished,
        exit_code: meta.exit_code,
        outcome: meta.status === "running" ? undefined : meta.status,
        progress: handle.progress,
        recent_lines: handle.lines.slice(-120),
      }
      writeHeartbeat(cache, hb)
    }

    // A local GGUF endpoint: make sure its llama-server is up before gbench starts.
    if (ep.provider === "llamacpp" && ep.gguf) {
      log.write("# starting llama-server for the GGUF endpoint\n")
      try {
        const st = await startLlamaServer(config.paths.config, ep, (l) => log.write(`# ${l}\n`))
        log.write(`# llama-server pid ${st.pid} on :${st.port}\n`)
      } catch (e) {
        lock.release()
        meta.status = "failed_to_start"
        meta.outcome_label = (e as Error).message
        meta.finished = new Date().toISOString()
        writeJsonAtomic(metaPath, meta)
        log.end(`# ${(e as Error).message}\n`)
        throw e
      }
    }

    const failStart = (e: Error): never => {
      lock.release()
      meta.status = "failed_to_start"
      meta.outcome_label = e.message
      meta.finished = new Date().toISOString()
      writeJsonAtomic(metaPath, meta)
      log.end(`# ${e.message}\n`)
      throw e
    }

    // Runtimes with their own network policy (sbx) allow the endpoint first.
    if (runtime.prepare) {
      try {
        await runtime.prepare({ endpointUrls: [plan.adapter ? `http://127.0.0.1:${plan.adapter.port}/v1` : ep.baseUrl], log: (l) => log.write(`# ${l}\n`) })
      } catch (e) {
        failStart(e as Error)
      }
    }

    // The endpoint adapter (reasoning budget, Ollama thinking switch) listens before gbench starts.
    let adapter: Adapter | undefined
    if (plan.adapter) {
      const a = plan.adapter
      try {
        adapter = await startAdapter({ upstream: a.upstream, provider: ep.provider, budget: a.budget, endMessage: a.endMessage, ollamaThinkingFix: a.ollamaThinkingFix, port: a.port, log: (l) => log.write(`# ${l}\n`) })
        log.write(`# endpoint adapter on :${adapter.port} → ${a.upstream}${a.budget ? ` · reasoning budget ${a.budget} tokens` : ""}${a.ollamaThinkingFix ? " · Ollama thinking switch" : ""}\n`)
      } catch (e) {
        const err = e as NodeJS.ErrnoException
        failStart(new Error(err.code === "EADDRINUSE" ? `endpoint adapter: port ${a.port} is in use (Settings → Adapter port, or another gbtui run is using it)` : `endpoint adapter: ${err.message}`))
      }
    }

    const env = gbenchEnv(launch.env)
    const child = spawn(launch.file, launch.args, { env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
    handle.attach(child, launch, runtime)
    emitEvent(cache, { event: "run_started", origin: req.origin, agent: req.agent, run_id: plan.runId, job_id: req.jobId, runtime: plan.selection.runtime, endpoint: ep.name, kind: req.mode.kind })

    let lastSuite: string | undefined
    let preflightSummary: RegExpMatchArray | null = null
    const infra: string[] = []
    const onLine = (raw: string) => {
      const line = redact.text(raw)
      preflightSummary = line.match(/PREFLIGHT:\s*(\d+) PASS,\s*(\d+) FAIL/) ?? preflightSummary
      const missing = line.match(/\[INFRA REQUIRED\]\s*(\S+) cannot run[^:]*:\s*(.*?)(?:\s+Provision|$)/)
      // gbench logs each one several times: keep one short reason per suite (the log has the rest).
      if (missing && !infra.some((x) => x.startsWith(`${missing[1]}:`))) infra.push(`${missing[1]}: ${shortReason(missing[2] ?? "")}`)
      log.write(`${line}\n`)
      handle.lines.push(line)
      if (handle.lines.length > MAX_LINES) handle.lines.splice(0, handle.lines.length - (MAX_LINES - 1000))
      const next = feedLine(handle.progress, line)
      if (next !== handle.progress) {
        handle.progress = next
        if (next.suite && next.suite !== lastSuite) {
          lastSuite = next.suite
          emitEvent(cache, { event: "suite_started", origin: req.origin, agent: req.agent, run_id: plan.runId, job_id: req.jobId, suite: next.suite })
        }
        handle.emit("progress", next)
      }
      handle.emit("line", line)
      dirty = true
      heartbeat()
    }
    const pipe = (stream: NodeJS.ReadableStream | null) => {
      if (!stream) return
      let buf = ""
      stream.setEncoding("utf8")
      stream.on("data", (chunk: string) => {
        buf += chunk
        // tqdm redraws with \r; treat it as a line break so bars are parsed live.
        const parts = buf.split(/\r\n|\n|\r/)
        buf = parts.pop() ?? ""
        for (const p of parts) if (p.trim()) onLine(p)
      })
      stream.on("end", () => {
        if (buf.trim()) onLine(buf)
        buf = ""
      })
    }
    pipe(child.stdout)
    pipe(child.stderr)

    const scan = setInterval(() => {
      const gdir = findGbenchDir(plan.runDir)
      if (!gdir) return
      const next = applyDirCounts(handle.progress, scanRunDir(gdir, known))
      if (next.done !== handle.progress.done || next.phase !== handle.progress.phase) {
        handle.progress = next
        emitEvent(cache, { event: "progress", origin: req.origin, agent: req.agent, run_id: plan.runId, job_id: req.jobId, completed: next.done, total: next.total })
        handle.emit("progress", next)
        dirty = true
      }
      heartbeat()
    }, 1000)

    let finished = false
    const finish = (code: number | null, signal: NodeJS.Signals | null, spawnError?: string) => {
      if (finished) return
      finished = true
      // sbx writes gbench's pid to a file in the shared workspace (for cancel): gone with the run.
      if (launch.handle?.endsWith(".pid")) rmSync(launch.handle, { force: true })
      clearInterval(scan)
      const exit = interpretExit(code, signal, handle.wasCancelled)
      const gdir = findGbenchDir(plan.runDir)
      const artifacts = gdir ? readRun(gdir) : undefined
      if (gdir) handle.progress = applyDirCounts(handle.progress, scanRunDir(gdir, known))
      meta.status = spawnError ? "failed_to_start" : exit.outcome === "unknown" ? "harness_error" : exit.outcome
      meta.outcome_label = spawnError ? `could not start ${launch.file}: ${spawnError}` : exit.label
      // gbench --preflight exits 2 when any check fails: say which, not just "harness error".
      if (!spawnError && code === 2 && preflightSummary) meta.outcome_label = `preflight: ${preflightSummary[2]} check(s) failed, ${preflightSummary[1]} passed — see the table in the log`
      // A suite that needs a locally built image: name it and how to build it.
      else if (!spawnError && code === 2 && infra.length) meta.outcome_label = `infrastructure missing for ${infra.length} suite(s), not a verdict on the model — ${infra.join(" · ")} — the log has gbench's exact fix`
      meta.exit_code = code
      meta.finished = new Date().toISOString()
      meta.elapsed_s = Math.round((Date.parse(meta.finished) - Date.parse(meta.started)) / 100) / 10
      meta.result_dir = gdir
      if (adapter && meta.adapter) {
        meta.adapter.stats = { ...adapter.stats }
        if (adapter.stats.budget_hits) log.write(`# reasoning budget reached in ${adapter.stats.budget_hits} of ${adapter.stats.chat} replies\n`)
        void adapter.close()
      }
      writeJsonAtomic(metaPath, meta)
      log.end(`# exit ${code ?? signal} — ${meta.outcome_label}\n`)
      heartbeat(true)
      emitEvent(cache, { event: "run_finished", origin: req.origin, agent: req.agent, run_id: plan.runId, job_id: req.jobId, status: meta.status, exit_code: code, result_dir: gdir })
      lock.release()
      if (config.settings.notifyOnFinish && !this.deps.env?.GBTUI_NO_NOTIFY) notifyFinished(meta)
      if (config.settings.onCompleteHook) runHook(config.settings.onCompleteHook, meta)
      // Keep the finished heartbeat briefly so watchers see the final state.
      setTimeout(() => removeHeartbeat(cache, plan.runId), 15_000).unref()
      handle.finish({ meta, exit, artifacts })
    }
    child.on("error", (e) => finish(null, null, e.message))
    child.on("close", (code, signal) => finish(code, signal))
    heartbeat(true)
    return handle
  }
}
