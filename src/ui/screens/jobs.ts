// Approvals & jobs: runs agents asked for that need a human decision, and
// every background job with its outcome.

import { split, truncate, wrap, type Frame, type Rect } from "tui"
import type { Job } from "../../core/jobs.ts"
import type { Screen } from "../state.ts"
import { panel, pill, put } from "../theme/fx.ts"
import { statusColor, type Rgb } from "../theme/theme.ts"
import { sectionTitle } from "../widgets/chrome.ts"
import { DataList } from "../widgets/datalist.ts"
import { actorColor, actorOf } from "../widgets/notebook.ts"
import { Prompt } from "../widgets/forms.ts"

function describe(j: Job): string {
  const m = j.spec.mode
  const what = m.kind === "evals" || m.kind === "preflight" ? `${m.kind} ${m.suites.join(" ")}` : m.kind === "performance" ? `perf ${m.profile}` : m.kind
  return `${j.spec.endpoint} · ${what}`
}

/** "2026-12-11 08:38:29" in the local time zone. */
export function localTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export default function jobsScreen(): Screen {
  const list = new DataList("jobs")
  const prompt = new Prompt()
  let jobs: Job[] = []
  let last = 0

  return {
    id: "jobs",
    title: "Approvals",
    overlay: (frame, area, ui) => prompt.draw(frame, area, ui),
    capturing: () => prompt.active || list.filtering,
    view(frame, area, ui) {
      const t = ui.theme
      if (Date.now() - last > 1000) {
        jobs = ui.jobs.list()
        last = Date.now()
      }
      const pending = jobs.filter((j) => j.status === "pending_approval")
      const page = { x: area.x + 2, y: area.y + 1, columns: area.columns - 4, rows: area.rows - 1 }
      sectionTitle(frame, page.x, page.y, "Approvals & jobs", ui, t.bg, pending.length ? `${pending.length} waiting for you` : "nothing waiting")
      const body = { x: page.x, y: page.y + 2, columns: page.columns, rows: page.rows - 2 }
      const [left, right] = split(body, "columns", [-3, -2], 2)
      if (!left || !right) return
      const li = panel(frame, left, t.raised, t.rule)
      // Like a queue: waiting for a human, running, waiting their turn (oldest
      // first, the order they will run in), then finished (newest first).
      const byAge = (a: Job, b: Job) => a.created_at.localeCompare(b.created_at)
      const ordered = [
        ...pending,
        ...jobs.filter((j) => j.status === "running"),
        ...jobs.filter((j) => j.status === "queued").sort(byAge),
        ...jobs.filter((j) => !["pending_approval", "running", "queued"].includes(j.status)),
      ]
      list.draw(frame, { x: li.x - 1, y: li.y, columns: li.columns + 2, rows: li.rows }, ui, [
        { label: "status", width: 17 },
        { label: "job", width: 26 },
        { label: "what", width: "flex" },
        { label: "by", width: 12 },
      ], ordered.map((j) => ({
        id: j.job_id,
        cells: [j.status.replace("_", " "), j.job_id, describe(j), actorOf(j)],
        colors: [statusColor(t, j.status), t.faint, undefined, actorColor(t, actorOf(j))],
        draw: (fr: Frame, col: number, rect: Rect, bg: Rgb) => {
          if (col !== 0) return false
          put(fr, rect.x, rect.y, j.status === "pending_approval" ? "◷" : "●", statusColor(t, j.status), bg, { bold: true })
          put(fr, rect.x + 2, rect.y, j.status.replace("_", " "), statusColor(t, j.status), bg)
          return true
        },
      })), { empty: "no jobs — agents create them with gbt run --background" })
      const j = ordered.find((x) => x.job_id === list.selected?.id)
      const ri = panel(frame, right, t.raised, t.rule, j?.job_id ?? "job", t.text, j ? statusColor(t, j.status) : t.faint)
      if (!j) return
      let y = ri.y
      pill(frame, ri.x, y++, j.status.replace("_", " "), statusColor(t, j.status), t.bg, t.raised)
      y++
      const kv: [string, string][] = [
        ["endpoint", j.spec.endpoint],
        ["what", describe(j)],
        ["runtime", j.spec.runtime ?? "auto"],
        ["by", actorOf(j)],
        ["created", localTime(j.created_at)],
        ["run", j.run_id ?? "—"],
        ["outcome", j.outcome ?? j.error ?? "—"],
      ]
      for (const [k, v] of kv) {
        put(frame, ri.x, y, k, t.faint, t.raised, { bold: true })
        for (const l of wrap(v, ri.columns - 10).slice(0, 3)) {
          if (y >= ri.y + ri.rows) break
          put(frame, ri.x + 10, y++, l, t.soft, t.raised)
        }
      }
      if (j.approval?.reasons.length && y + 2 < ri.y + ri.rows) {
        y++
        put(frame, ri.x, y++, "why approval", t.warn, t.raised, { bold: true })
        for (const r of j.approval.reasons) if (y < ri.y + ri.rows) put(frame, ri.x, y++, truncate(`· ${r}`, ri.columns), t.soft, t.raised)
        if (j.approval.decision) put(frame, ri.x, Math.min(y, ri.y + ri.rows - 1), `${j.approval.decision} by ${j.approval.by ?? "?"}${j.approval.note ? ` — ${j.approval.note}` : ""}`, t.muted, t.raised)
      }
    },
    keys(key, ui) {
      if (prompt.active) return prompt.keys(key)
      if (list.keys(key)) return true
      const j = jobs.find((x) => x.job_id === list.selected?.id)
      if (!j) return false
      const by = ui.svc.env.USER ?? "human"
      if (key.name === "char" && key.text === "y" && j.status === "pending_approval") {
        ui.jobs.decide(j.job_id, "approved", by)
        ui.jobs.launchWorker(j.job_id, ui.svc.env)
        ui.toast(`approved ${j.job_id} — it is starting`, "good")
      } else if (key.name === "char" && key.text === "n" && j.status === "pending_approval") {
        prompt.open({ title: "Deny", label: "reason (optional, the agent sees it)", value: "", onSubmit: (note) => {
          ui.jobs.decide(j.job_id, "denied", by, note || undefined)
          ui.toast(`denied ${j.job_id}`, "info")
        } })
      } else if (key.name === "char" && key.text === "c") {
        ui.jobs.cancel(j.job_id)
        ui.toast(`cancelling ${j.job_id}`, "warn")
      } else if (key.name === "enter" && j.run_id) {
        void import("./live.ts").then((m) => ui.push(m.default(j.run_id)))
      } else return false
      last = 0
      return true
    },
    help: () => [
      { keys: "y", label: "approve" },
      { keys: "n", label: "deny" },
      { keys: "c", label: "cancel" },
      { keys: "Enter", label: "live" },
    ],
  }
}
