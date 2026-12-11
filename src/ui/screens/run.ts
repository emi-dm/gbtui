// New run: a form on the left, a live preview on the right (the exact gbench
// command, the runtime gbtui picked and why, what each suite needs).

import { split, truncate, wrap } from "tui"
import type { RunMode } from "../../gbench/argv.ts"
import type { RunSettingsKind } from "./run-types.ts"
import { RunActiveError, type AdapterPlan, type ReasoningOptions } from "../../core/runner.ts"
import { classOf } from "../../runtime/requirements.ts"
import type { Selection } from "../../runtime/select.ts"
import type { Screen, UiState } from "../state.ts"
import { panel, pill, put } from "../theme/fx.ts"
import { sectionTitle } from "../widgets/chrome.ts"
import { classBadge } from "../widgets/runtime-state.ts"
import { DataList } from "../widgets/datalist.ts"
import { Form, Prompt, type Field } from "../widgets/forms.ts"
import { pickSuites } from "./suites.ts"
import { pillarKey, suitesOfPillar } from "../../gbench/catalog.ts"

export default function runScreen(): Screen {
  const form = new Form("run")
  const prompt = new Prompt()
  let endpoint = ""
  let batch: string[] = []
  let kind: RunSettingsKind = "evals"
  let suites: string[] = []
  let goldenTasks: string[] = []
  let limit: number | undefined
  let maxOut = 64000
  let thinking = false
  /** undefined = the endpoint's own setting. */
  let reasoningBudget: number | undefined
  let endMessage: string | undefined
  let runtime = "auto"
  let perf: "personal" | "serving" | "stress" | "full" = "personal"
  let preview: { command: string; selection: Selection; adapter?: AdapterPlan } | undefined
  let previewError: string | undefined
  let previewKey = ""
  let dry: { ok: boolean; tail: string[] } | undefined
  let starting = false

  const mode = (): RunMode => {
    switch (kind) {
      case "golden":
        return { kind: "golden", tasks: goldenTasks.length ? goldenTasks : undefined }
      case "quality":
        return { kind: "quality" }
      case "performance":
        return { kind: "performance", profile: perf, thinking }
      case "preflight":
        return { kind: "preflight", suites, maxOutputTokens: maxOut }
      default:
        return { kind: "evals", suites, maxOutputTokens: maxOut, limit, thinking }
    }
  }

  const reasoning = (): ReasoningOptions | undefined =>
    reasoningBudget === undefined && endMessage === undefined ? undefined : { ...(reasoningBudget !== undefined ? { budget: reasoningBudget } : {}), ...(endMessage !== undefined ? { endMessage } : {}) }

  const refresh = (ui: UiState) => {
    const ep = ui.svc.config.endpoint(endpoint)
    const key = JSON.stringify([endpoint, mode(), runtime, reasoning()])
    if (key === previewKey || !ep) return
    previewKey = key
    dry = undefined
    if (kind === "evals" && !suites.length) {
      preview = undefined
      previewError = "pick at least one suite"
      return
    }
    ui.svc.runner.plan({ endpoint: ep, mode: mode(), runtime: runtime as "auto", origin: "tui", reasoning: reasoning() }).then(
      (p) => {
        preview = { command: p.command, selection: p.selection, adapter: p.adapter }
        previewError = undefined
        ui.redraw()
      },
      (e: Error) => {
        preview = undefined
        previewError = e.message
        ui.redraw()
      },
    )
  }

  /**
   * Before launching: are the images the suites need there, in the runtime the
   * run will use? If not, the person decides (provision screen). Fast when no
   * suite needs more than HTTP.
   */
  const withInfra = async (ui: UiState, endpointName: string, launch: (ui: UiState) => void) => {
    const ep = ui.svc.config.endpoint(endpointName)
    const needs = (kind === "evals" || kind === "preflight") && suites.length > 0
    if (!ep || !needs) return launch(ui)
    starting = true
    ui.toast("checking the suites' images…", "info", 3000)
    try {
      const { checkInfra } = await import("../../core/provision.ts")
      const plan = await checkInfra(ui.svc, { endpoint: ep, mode: mode(), runtime: runtime as "auto", origin: "tui", reasoning: reasoning() })
      starting = false
      if (plan?.error) ui.toast(plan.error, "warn", 8000)
      if (plan && (plan.builds.length || plan.manual.length)) {
        const { provisionScreen } = await import("./provision.ts")
        ui.push(provisionScreen(plan, launch))
        return
      }
    } catch (e) {
      ui.toast(`image check skipped: ${(e as Error).message}`, "warn", 6000)
    } finally {
      starting = false
    }
    launch(ui)
  }

  const startBatch = (ui: UiState) => {
    const ids: string[] = []
    for (const name of batch) {
      const job = ui.jobs.create({ endpoint: name, mode: mode(), runtime: runtime as "auto", reasoning: reasoning() }, "tui", undefined)
      ui.jobs.launchWorker(job.job_id, ui.svc.env)
      ids.push(job.job_id)
    }
    ui.toast(`${ids.length} runs queued — they run one after another`, "good", 6000)
    void import("./live.ts").then((m) => {
      ui.pop()
      ui.push(m.default())
    })
  }

  const start = async (ui: UiState) => {
    if (starting) return
    if (batch.length > 1) return withInfra(ui, batch[0] ?? "", startBatch)
    return withInfra(ui, endpoint, (u) => void launchOne(u))
  }

  const launchOne = async (ui: UiState) => {
    const ep = ui.svc.config.endpoint(endpoint)
    if (!ep || starting) return
    starting = true
    try {
      const handle = await ui.svc.runner.start({ endpoint: ep, mode: mode(), runtime: runtime as "auto", origin: "tui", reasoning: reasoning() })
      ui.local = handle
      handle.on("progress", () => ui.redraw())
      handle.on("line", () => ui.redraw())
      void handle.done.then((r) => {
        ui.toast(`${r.meta.run_id}: ${r.exit.label}`, r.meta.status === "ok" ? "good" : r.meta.status === "cancelled" ? "info" : "bad", 8000)
        ui.runs.list({ force: true })
      })
      ui.poll()
      const live = await import("./live.ts")
      ui.pop()
      ui.push(live.default(handle.runId))
    } catch (e) {
      ui.toast(e instanceof RunActiveError ? "another run is active — see Live" : (e as Error).message, "bad", 7000)
    } finally {
      starting = false
    }
  }

  const fields = (ui: UiState): Field[] => {
    const names = ui.svc.config.settings.endpoints.map((e) => e.name)
    const f: Field[] = [
      batch.length > 1
        ? { kind: "action", label: "Endpoints", hint: `${batch.length} queued: ${batch.join(", ")}`, run: () => ui.push(pickEndpoints(batch, (b) => (batch = b))) }
        : { kind: "choice", label: "Endpoint", value: () => endpoint || "—", options: () => (names.length ? names : ["—"]), set: (v) => (endpoint = v), hint: "b: several endpoints (batch)" },
      { kind: "choice", label: "What", value: () => kind, options: () => ["evals", "golden", "performance", "quality", "preflight"], set: (v) => (kind = v as RunSettingsKind) },
    ]
    if (kind === "evals" || kind === "preflight") {
      // A whole pillar in one go (e.g. only coding); Suites still fine-tunes it.
      const pillars = ui.catalog?.pillars ?? []
      const current = pillars.find((p) => {
        const m = suitesOfPillar(p)
        return m.length === suites.length && m.every((x) => suites.includes(x))
      })
      f.push({
        kind: "choice",
        label: "Pillar",
        value: () => (current ? pillarKey(current.name) : suites.includes("all") ? "all" : "custom"),
        options: () => ["custom", "all", ...pillars.map((p) => pillarKey(p.name))],
        set: (v) => {
          if (v === "all") suites = ["all"]
          const p = pillars.find((x) => pillarKey(x.name) === v)
          if (p) suites = suitesOfPillar(p)
        },
        hint: current ? `${current.name.toLowerCase()} · ${suites.length} suites` : "←→ run a whole pillar (coding, mathematics, …)",
      })
      f.push({ kind: "action", label: "Suites", hint: suites.length ? truncate(suites.join(" "), 60) : "none picked — Enter to choose", run: () => ui.push(pickSuites(suites, (s) => (suites = s))) })
    }
    if (kind === "golden") f.push({ kind: "text", label: "Golden tasks", value: () => goldenTasks.join(" "), set: (v) => (goldenTasks = v.split(/[\s,]+/).filter(Boolean)), placeholder: "all 16", hint: "space-separated task ids" })
    if (kind === "evals") f.push({ kind: "number", label: "Samples / suite", value: () => limit, set: (v) => (limit = v), hint: "empty = the full set" })
    if (kind === "evals" || kind === "preflight") f.push({ kind: "number", label: "Max output tokens", value: () => maxOut, set: (v) => (maxOut = v ?? 64000), min: 1, hint: "sent as-is with Thinking on; without it gbench uses each suite's official cap" })
    if (kind === "performance") f.push({ kind: "choice", label: "Profile", value: () => perf, options: () => ["personal", "serving", "stress", "full"], set: (v) => (perf = v as typeof perf), hint: "personal: single-stream on this machine" })
    if (kind === "evals" || kind === "performance") f.push({ kind: "toggle", label: "Thinking", value: () => thinking, set: (v) => (thinking = v), hint: "--eval-thinking" })
    if (kind === "evals" && thinking) {
      const ep = ui.svc.config.endpoint(endpoint)
      f.push({ kind: "number", label: "Reasoning budget", value: () => reasoningBudget ?? ep?.reasoningBudget, set: (v) => (reasoningBudget = v ?? 0), min: 0, hint: "reasoning tokens per reply; then the model must answer (0/empty = no limit)" })
      f.push({ kind: "text", label: "End message", value: () => endMessage ?? ep?.reasoningEndMessage ?? "", set: (v) => (endMessage = v || undefined), placeholder: "gbtui's default", hint: "added to the reasoning when the budget runs out" })
    }
    f.push({ kind: "choice", label: "Runtime", value: () => runtime, options: () => ["auto", "host", "docker", "sbx"], set: (v) => (runtime = v), hint: "auto picks by what the suites need" })
    f.push({
      kind: "action",
      label: "Check with gbench",
      hint: "gbench --dry-run",
      run: () => {
        const ep = ui.svc.config.endpoint(endpoint)
        if (!ep) return
        void ui.svc.runner.plan({ endpoint: ep, mode: mode(), runtime: runtime as "auto", origin: "tui", reasoning: reasoning() }).then(async (p) => {
          const r = await ui.svc.gbench.dryRun({ ...p.spec, resultsDir: ui.svc.config.paths.cache })
          dry = { ok: r.ok, tail: r.output.trim().split("\n").slice(-6) }
          ui.toast(r.ok ? "gbench accepts this run" : "gbench refused this run — see the preview", r.ok ? "good" : "bad")
        }, (e: Error) => ui.toast(e.message, "bad"))
      },
    })
    f.push({ kind: "action", label: "Start", accent: true, hint: "runs in the background; follow it in Live", run: () => void start(ui) })
    return f
  }

  return {
    id: "run",
    title: "New run",
    overlay: (frame, area, ui) => prompt.draw(frame, area, ui),
    capturing: () => prompt.active,
    enter(ui) {
      const s = ui.svc.config.settings
      endpoint ||= s.active ?? s.endpoints[0]?.name ?? ""
      if (!suites.length) suites = [...s.run.suites]
      limit ??= s.run.limit
      maxOut = s.run.maxOutputTokens
      thinking = s.run.thinking
      runtime = s.runtime
      previewKey = ""
    },
    view(frame, area, ui) {
      const t = ui.theme
      refresh(ui)
      const page = { x: area.x + 2, y: area.y + 1, columns: area.columns - 4, rows: area.rows - 1 }
      sectionTitle(frame, page.x, page.y, "New run", ui, t.bg, "gbtui builds the gbench command; gbench validates it")
      const body = { x: page.x, y: page.y + 2, columns: page.columns, rows: page.rows - 2 }
      const [left, right] = split(body, "columns", [-1, -1], 2)
      if (!left || !right) return
      const fs = fields(ui)
      if (form.index >= fs.length) form.index = fs.length - 1
      const fi = panel(frame, left, t.raised, t.rule, "Run", t.text, t.accent)
      form.draw(frame, { x: fi.x - 1, y: fi.y, columns: fi.columns + 2, rows: fi.rows }, ui, fs, t.raised)
      if (!ui.svc.config.settings.endpoints.length) put(frame, fi.x, fi.y + fi.rows - 1, "No endpoints yet: add one first (Home → 4).", t.warn, t.raised)

      const pi = panel(frame, right, t.raised, t.rule, "Preview", t.text, t.accent2)
      let y = pi.y
      if (previewError) {
        for (const l of wrap(previewError, pi.columns)) put(frame, pi.x, y++, l, t.warn, t.raised)
      } else if (preview) {
        const sel = preview.selection
        let x = put(frame, pi.x, y, "runtime ", t.faint, t.raised, { bold: true })
        x = pill(frame, x, y, sel.runtime, t.accent2, t.bg, t.raised)
        y++
        for (const l of wrap(sel.reason, pi.columns)) put(frame, pi.x, y++, l, t.muted, t.raised)
        for (const w of sel.warnings) for (const l of wrap(`⚠ ${w}`, pi.columns)) put(frame, pi.x, y++, l, t.warn, t.raised)
        const a = preview.adapter
        if (a) {
          const what = [a.budget ? `reasoning budget ${a.budget} tokens` : "", a.ollamaThinkingFix ? "Ollama thinking switch" : ""].filter(Boolean).join(" · ")
          for (const l of wrap(`via gbtui's endpoint adapter :${a.port} — ${what}`, pi.columns)) put(frame, pi.x, y++, l, t.info, t.raised)
        }
        y++
        put(frame, pi.x, y++, "command", t.faint, t.raised, { bold: true })
        for (const l of wrap(preview.command, pi.columns).slice(0, 8)) put(frame, pi.x, y++, l, t.soft, t.raised)
        if (dry) {
          y++
          put(frame, pi.x, y++, dry.ok ? "✓ gbench --dry-run accepted" : "✗ gbench --dry-run refused", dry.ok ? t.good : t.bad, t.raised, { bold: true })
          if (!dry.ok) for (const l of dry.tail) if (y < pi.y + pi.rows) put(frame, pi.x, y++, truncate(l, pi.columns), t.muted, t.raised)
        }
        if ((kind === "evals" || kind === "preflight") && y + 2 < pi.y + pi.rows) {
          y++
          put(frame, pi.x, y++, "suites", t.faint, t.raised, { bold: true })
          for (const s of suites) {
            if (y >= pi.y + pi.rows) break
            const c = classOf(s)
            put(frame, pi.x, y, s, t.soft, t.raised)
            classBadge(frame, pi.x + pi.columns - 7, y, t, c, t.raised)
            if (c === "docker" && pi.columns > 40) put(frame, pi.x + Math.min(24, Math.floor(pi.columns * 0.4)), y, "checked before the run starts", t.faint, t.raised, { italic: true })
            y++
          }
        }
      } else {
        put(frame, pi.x, y, "working out the command…", t.faint, t.raised, { italic: true })
      }
    },
    keys(key, ui) {
      if (prompt.active) return prompt.keys(key)
      if (key.name === "char" && key.text === "b") {
        ui.push(pickEndpoints(batch.length ? batch : endpoint ? [endpoint] : [], (b) => (batch = b)))
        return true
      }
      return form.keys(key, fields(ui), prompt)
    },
    help: () => [
      { keys: "↑↓", label: "field" },
      { keys: "←→", label: "change" },
      { keys: "Enter", label: "edit/run" },
      { keys: "b", label: "batch" },
    ],
  }
}

/** Multi-select of saved endpoints for a batch. */
function pickEndpoints(initial: string[], done: (names: string[]) => void): Screen {
  const list = new DataList("pick-endpoints")
  for (const n of initial) list.marked.add(n)
  return {
    id: "pick-endpoints",
    title: "Batch",
    view(frame, area, ui) {
      const t = ui.theme
      const page = { x: area.x + 2, y: area.y + 1, columns: area.columns - 4, rows: area.rows - 1 }
      sectionTitle(frame, page.x, page.y, "Batch", ui, t.bg, "Space marks endpoints · they run one after another, as queued jobs")
      const inner = panel(frame, { x: page.x, y: page.y + 2, columns: page.columns, rows: page.rows - 2 }, t.raised, t.rule, `${list.marked.size} selected`, t.text, t.accent)
      list.draw(frame, { x: inner.x - 1, y: inner.y, columns: inner.columns + 2, rows: inner.rows }, ui, [
        { label: "endpoint", width: 26 }, { label: "model", width: "flex" }, { label: "provider", width: 10 }, { label: "quant", width: 8 },
      ], ui.svc.config.settings.endpoints.map((e) => ({ id: e.name, cells: [e.name, e.model, e.provider ?? "?", e.quant ?? ""] })), { checkboxes: true })
    },
    keys(key, ui) {
      if (list.keys(key, { multi: true })) return true
      if (key.name === "enter") {
        done([...list.marked])
        ui.pop()
        return true
      }
      return false
    },
    help: () => [{ keys: "Space", label: "mark" }, { keys: "Enter", label: "done" }],
  }
}
