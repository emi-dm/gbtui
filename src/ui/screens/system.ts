// Runtimes: what host, docker and sbx can run on this machine, and the exact
// commands to make each ready. `i` sets the sbx sandbox up in place: create,
// network rule scoped to that sandbox (Hugging Face, install sources, the
// saved endpoints), gbench — no rule to approve by hand.

import { split, truncate, wrap } from "tui"
import { COMPAT } from "../../assets.ts"
import type { RuntimeId, RuntimeStatus } from "../../runtime/types.ts"
import type { SbxRuntime } from "../../runtime/sbx.ts"
import type { Screen, UiState } from "../state.ts"
import { fillRect, panel, pill, put, spinner } from "../theme/fx.ts"
import { mix } from "../theme/theme.ts"
import { sectionTitle } from "../widgets/chrome.ts"
import { classBadge, runtimeBadge, runtimeColor } from "../widgets/runtime-state.ts"

const ORDER: RuntimeId[] = ["host", "sbx", "docker"]
const ABOUT: Record<RuntimeId, string> = {
  host: "gbench runs directly here. On Linux with bubblewrap it can run code-executing suites; with Docker, grader suites too (their helper containers use your Docker).",
  sbx: "A Docker Sandboxes microVM: Linux + bubblewrap + its own Docker. Runs every class without handing out your Docker socket.",
  docker: "gbench runs in a throwaway container made from gbtui's runner image (gbtui/gbench). Grader suites also need your Docker socket inside it (Settings → Docker socket).",
}

/** The steps that make a runtime fully usable here; [] when there is nothing to do. */
function todoFor(id: RuntimeId, s: RuntimeStatus | undefined): { text: string; cmd?: string; note?: boolean }[] {
  if (!s) return []
  const r = s.reason
  const out: { text: string; cmd?: string; note?: boolean }[] = []
  if (id === "host") {
    if (!s.canRun.linux) out.push(process.platform === "linux" ? { text: "install bubblewrap for code-executing suites", cmd: "$ sudo apt install bubblewrap" } : { text: "code-executing suites can't run on macOS; gbtui sends them to sbx or docker", note: true })
    if (!s.canRun.docker) out.push({ text: "start Docker for grader suites" })
  } else if (id === "docker") {
    if (/daemon|Cannot connect/i.test(r)) out.push({ text: "start Docker Desktop" })
    else if (!s.available) out.push({ text: "build the runner image gbench runs in", cmd: "$ gbt docker build" })
    else {
      if (s.details["docker CLI"]) out.push({ text: "rebuild the runner image (it lacks the Docker CLI)", cmd: "$ gbt docker build" })
      if (s.details.socket === "not mounted") out.push({ text: "for grader suites: allow the Docker socket", cmd: "Settings → Docker socket" })
    }
  } else if (id === "sbx") {
    if (/not installed/.test(r) && /Docker Sandboxes/.test(r)) out.push({ text: "install Docker Sandboxes (sbx)" })
    else if (!s.available) out.push({ text: "create the sandbox and install gbench", cmd: "press i  ·  or $ gbt sbx init" })
  }
  return out
}

export default function systemScreen(): Screen {
  let index = 0
  let probing = false
  let setup: { lines: string[]; done?: boolean; error?: string } | undefined
  const runSetup = (ui: UiState) => {
    if (setup && !setup.done) return
    const sbx = ui.svc.runtimes.sbx as SbxRuntime
    const st = ui.svc.config.settings
    const urls = [...st.endpoints.map((e) => e.baseUrl), `http://127.0.0.1:${st.adapter?.port ?? 11439}/v1`]
    setup = { lines: [] }
    const cur = setup
    void sbx.setup({ spec: COMPAT.install.spec, endpointUrls: urls, onLine: (l) => {
      cur.lines.push(l)
      if (cur.lines.length > 200) cur.lines.splice(0, 100)
      ui.redraw()
    } }).then((r) => {
      cur.done = true
      ui.toast(`sandbox ${sbx.opts.name} ready${r.installed ? " · gbench installed" : ""}`, "good", 6000)
      probe(ui)
    }, (e: Error) => {
      cur.done = true
      cur.error = e.message
      ui.toast(e.message, "bad", 9000)
      ui.redraw()
    })
  }
  const probe = (ui: UiState) => {
    probing = true
    void ui.probeRuntimes(true).then(() => {
      probing = false
      ui.redraw()
    })
  }
  return {
    id: "system",
    title: "Runtimes",
    enter: probe,
    view(frame, area, ui) {
      const t = ui.theme
      const page = { x: area.x + 2, y: area.y + 1, columns: area.columns - 4, rows: area.rows - 1 }
      const pref = ui.svc.config.settings.runtime
      const prefSt = pref === "auto" ? undefined : ui.runtimes[pref]
      // Where gbench runs (the preference) vs where gbtui itself runs: two separate things.
      sectionTitle(frame, page.x, page.y, "Runtimes", ui, t.bg)
      {
        let x = page.x + 10
        x = put(frame, x, page.y, "gbench runs go to ", t.faint, t.bg)
        x = pref === "auto" ? put(frame, x, page.y, " auto ", t.text, mix(t.bg, t.accent, 0.3), { bold: true }) : runtimeBadge(frame, x, page.y, t, pref, pref.length + 2)
        x = put(frame, x + 1, page.y, pref === "auto" ? "(gbtui picks per run)" : prefSt && !prefSt.available ? "(not ready — runs fall back)" : "(your preference · Enter to change)", prefSt && !prefSt.available ? t.warn : t.faint, t.bg)
        const where = ui.svc.sandbox.inside ? `gbtui itself is inside sandbox ${ui.svc.sandbox.name ?? ""}` : `gbtui itself runs on this ${process.platform === "darwin" ? "Mac" : "machine"}`
        if (x + 5 + where.length < page.x + page.columns - 14) put(frame, x + 3, page.y, `· ${where}`, t.faint, t.bg)
      }
      if (probing) put(frame, page.x + page.columns - 12, page.y, `${spinner(frame.time)} probing`, t.info, t.bg)
      const body = { x: page.x, y: page.y + 2, columns: page.columns, rows: page.rows - 2 }
      const cols = split(body, "columns", [-1, -1, -1], 2)
      ORDER.forEach((id, i) => {
        const r = cols[i]
        if (!r) return
        const s = ui.runtimes[id]
        const on = i === index
        const rc = runtimeColor(t, id)
        const inner = panel(frame, r, t.raised, on ? rc : mix(t.rule, rc, 0.35), id, t.text, rc)
        let y = inner.y
        let px = runtimeBadge(frame, inner.x, y, t, id)
        px = pill(frame, px + 1, y, s ? (s.available ? "ready" : "not ready") : "…", s?.available ? t.good : t.faint, t.bg, t.raised)
        if (pref === id) put(frame, px + 1, y, "★ preferred", rc, t.raised, { bold: true })
        y += 2
        for (const l of wrap(ABOUT[id], inner.columns)) put(frame, inner.x, y++, l, t.muted, t.raised)
        y++
        for (const c of ["http", "linux", "docker"] as const) {
          const ok = s?.canRun[c]
          put(frame, inner.x, y, ok ? "✓" : "✗", ok ? t.good : mix(t.raised, t.bad, 0.6), t.raised, { bold: true })
          classBadge(frame, inner.x + 2, y, t, c, t.raised)
          put(frame, inner.x + 11, y++, c === "http" ? "HTTP-only suites" : c === "linux" ? "code-executing suites (Linux sandbox)" : "grader suites (helper containers)", ok ? t.text : t.faint, t.raised)
        }
        y++
        if (s) {
          for (const l of wrap(s.reason, inner.columns)) put(frame, inner.x, y++, l, t.soft, t.raised)
          for (const [k, v] of Object.entries(s.details)) {
            if (y >= inner.y + inner.rows - 4) break
            put(frame, inner.x, y++, truncate(`${k}: ${v}`, inner.columns), t.faint, t.raised)
          }
        }
        if (id === "sbx" && setup) {
          const tail = setup.lines.slice(-Math.max(1, inner.y + inner.rows - y - 2))
          put(frame, inner.x, y++, setup.done ? (setup.error ? "✗ setup failed" : "✓ setup done") : `${spinner(frame.time)} setting up…`, setup.error ? t.bad : setup.done ? t.good : t.info, t.raised, { bold: true })
          for (const l of tail) if (y < inner.y + inner.rows) put(frame, inner.x, y++, truncate(l, inner.columns), t.faint, t.raised)
          if (!setup.done) ui.ambient()
          return
        }
        // What to do: spelled out, so nobody has to guess whether to run something.
        const todo = todoFor(id, s)
        const steps = todo.filter((st) => !st.note)
        const notes = todo.filter((st) => st.note)
        const tone = steps.length ? t.warn : t.good
        const boxBg = mix(t.raised, tone, 0.08)
        const lines: { text: string; color: number; bold?: boolean; indent: number }[] = []
        if (!steps.length) lines.push({ text: s?.available ? "ready — gbtui uses it when a run needs it" : "checking…", color: t.muted, indent: 0 })
        steps.forEach((st, n) => {
          for (const [k, l] of wrap(`${n + 1}. ${st.text}`, inner.columns - 3).entries()) lines.push({ text: l, color: t.text, indent: k ? 3 : 0 })
          if (st.cmd) lines.push({ text: st.cmd, color: t.accent, bold: true, indent: 3 })
        })
        for (const st of notes) for (const [k, l] of wrap(`note: ${st.text}`, inner.columns - 2).entries()) lines.push({ text: l, color: t.info, indent: k ? 2 : 0 })
        const boxH = Math.min(inner.rows, 1 + lines.length)
        const by = inner.y + inner.rows - boxH
        if (by <= y) return
        fillRect(frame, { x: inner.x - 1, y: by, columns: inner.columns + 2, rows: boxH }, boxBg)
        for (let k = 0; k < boxH; k++) put(frame, inner.x - 1, by + k, "▎", tone, boxBg)
        put(frame, inner.x, by, steps.length ? `TO DO · ${steps.length} step${steps.length === 1 ? "" : "s"}` : "✓ NOTHING TO DO", tone, boxBg, { bold: true })
        lines.forEach((l, k) => {
          if (by + 1 + k < inner.y + inner.rows) put(frame, inner.x + l.indent, by + 1 + k, truncate(l.text, inner.columns - l.indent), l.color, boxBg, { bold: l.bold })
        })
      })
    },
    keys(key, ui) {
      if (key.name === "left") index = (index + 2) % 3
      else if (key.name === "right" || key.name === "tab") index = (index + 1) % 3
      else if (key.name === "char" && key.text === "r") probe(ui)
      else if (key.name === "char" && key.text === "i") {
        index = ORDER.indexOf("sbx")
        runSetup(ui)
      }
      else if (key.name === "enter") {
        const id = ORDER[index] as RuntimeId
        void ui.svc.config.update((s) => {
          s.runtime = id
        })
        ui.toast(`runtime preference: ${id}`, "good", 2000)
      } else return false
      return true
    },
    help: () => [
      { keys: "←→", label: "runtime" },
      { keys: "Enter", label: "prefer" },
      { keys: "r", label: "re-probe" },
      { keys: "i", label: "set up sbx" },
    ],
  }
}
