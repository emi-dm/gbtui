// Settings: the form on the left; on the right, what the selected setting
// does and the state of this installation (gbench, runtimes, folders,
// approvals, agent skill).

import { split, truncate } from "tui"
import type { Screen, UiState } from "../state.ts"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { loadPolicy } from "../../core/jobs.ts"
import { runtimeState } from "../widgets/runtime-state.ts"
import { findLegacy, type LegacyFinding } from "../../core/legacy.ts"
import { panel, put } from "../theme/fx.ts"
import { themeNames } from "../theme/theme.ts"
import { sectionTitle } from "../widgets/chrome.ts"
import { Form, Prompt, type Field } from "../widgets/forms.ts"

const SKILL_DIRS = [join(homedir(), ".claude", "skills"), join(homedir(), ".agents", "skills"), join(homedir(), ".codex", "skills")]

/** What each setting does, in a sentence or two (shown beside the form). */
const DETAILS: Record<string, string> = {
  Theme: "Colours for the whole TUI. ←→ previews live; it is saved when you leave the field.",
  Runtime: "Where gbench runs unless a run says otherwise. auto: the host when it can run the suites, else docker (or sbx when installed) for suites that need Linux or Docker.",
  "Reduced motion": "Turns off transitions, shimmer and glides. Also honoured: GBTUI_REDUCED_MOTION=1 and NO_COLOR.",
  "Intro animation": "The GBENCH wordmark over an aurora when the TUI opens. About 1.2 s; any key skips it.",
  "Samples / suite": "Default --eval-limit for new runs. Empty runs every sample (slow, but the only leaderboard-grade number).",
  "Max output tokens": "Default --max-output-tokens. High (64000) so reasoning models are not cut off; it only applies with Thinking on — without it each suite keeps its official cap.",
  Thinking: "Default --eval-thinking: lets reasoning models think, with Max output tokens as the budget.",
  "Results folder": "Where gbench writes run folders and gbtui indexes them. Empty = the default under your data folder.",
  "gbench executable": "A specific gbench binary. Empty = found on PATH or in uv's tool dir.",
  "Notify on finish": "A desktop notification when a run ends (osascript on macOS, notify-send on Linux).",
  "Ollama thinking switch": "Ollama ignores gbench's thinking switch (chat_template_kwargs.enable_thinking), so a reasoning model thinks anyway and short suite caps cut its replies before the answer. gbtui's endpoint adapter turns Thinking off into reasoning_effort \"none\" for Ollama reasoning models.",
  "Adapter port": "Port (127.0.0.1) of gbtui's endpoint adapter, the local proxy that enforces reasoning budgets and the Ollama thinking switch. The sbx sandbox is allowed to reach it. Per-model budgets: Endpoints → R.",
  "Docker socket": "Mounts /var/run/docker.sock in the docker runtime so grader suites (swe_bench, bfcl…) can start their helper containers. That gives the container root on your machine.",
}

function wrap(text: string, width: number): string[] {
  const out: string[] = []
  let line = ""
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) out.push(line)
  return out
}

let legacy: LegacyFinding[] | undefined

export default function settingsScreen(): Screen {
  const form = new Form("settings")
  const prompt = new Prompt()
  const save = (ui: UiState, fn: (s: UiState["svc"]["config"]["settings"]) => void) => void ui.svc.config.update(fn).then(() => ui.redraw())

  const fields = (ui: UiState): Field[] => {
    const s = ui.svc.config.settings
    return [
      { kind: "choice", label: "Theme", value: () => ui.theme.name, options: () => [...themeNames()], set: (v) => ui.setTheme(v as never), hint: "←→ previews live" },
      { kind: "choice", label: "Runtime", value: () => s.runtime, options: () => ["auto", "host", "docker", "sbx"], set: (v) => save(ui, (x) => (x.runtime = v as typeof x.runtime)), hint: "where gbench runs by default" },
      { kind: "toggle", label: "Reduced motion", value: () => s.reducedMotion, set: (v) => {
        ui.reduced = v
        save(ui, (x) => (x.reducedMotion = v))
      }, hint: "no transitions, shimmer or glides" },
      { kind: "toggle", label: "Intro animation", value: () => s.intro !== false, set: (v) => save(ui, (x) => (x.intro = v)), hint: "~1.2 s opening (any key skips it)" },
      { kind: "number", label: "Samples / suite", value: () => s.run.limit, set: (v) => save(ui, (x) => (x.run.limit = v)), hint: "default --eval-limit" },
      { kind: "number", label: "Max output tokens", value: () => s.run.maxOutputTokens, set: (v) => save(ui, (x) => (x.run.maxOutputTokens = v ?? 64000)), min: 1 },
      { kind: "toggle", label: "Thinking", value: () => s.run.thinking, set: (v) => save(ui, (x) => (x.run.thinking = v)) },
      { kind: "text", label: "Results folder", value: () => s.resultsDir ?? "", set: (v) => save(ui, (x) => (x.resultsDir = v || undefined)), placeholder: ui.svc.config.paths.results },
      { kind: "text", label: "gbench executable", value: () => s.gbenchBin ?? "", set: (v) => save(ui, (x) => (x.gbenchBin = v || undefined)), placeholder: ui.gbench?.install.bin ?? "found on PATH" },
      { kind: "toggle", label: "Notify on finish", value: () => s.notifyOnFinish, set: (v) => save(ui, (x) => (x.notifyOnFinish = v)) },
      { kind: "toggle", label: "Ollama thinking switch", value: () => s.adapter?.ollamaThinkingFix !== false, set: (v) => save(ui, (x) => (x.adapter = { port: x.adapter?.port ?? 11439, ollamaThinkingFix: v })), hint: "Thinking off really turns thinking off on Ollama" },
      { kind: "number", label: "Adapter port", value: () => s.adapter?.port ?? 11439, set: (v) => save(ui, (x) => (x.adapter = { ollamaThinkingFix: x.adapter?.ollamaThinkingFix ?? true, port: v ?? 11439 })), min: 1024, hint: "endpoint adapter (reasoning budget)" },
      { kind: "toggle", label: "Docker socket", value: () => s.docker.mountSocket, set: (v) => save(ui, (x) => (x.docker.mountSocket = v)), hint: "lets the docker runtime run grader suites; equals root on the host" },
    ]
  }

  return {
    id: "settings",
    title: "Settings",
    overlay: (frame, area, ui) => prompt.draw(frame, area, ui),
    capturing: () => prompt.active,
    enter(ui) {
      if (legacy === undefined) void findLegacy(ui.svc.env).then((l) => {
        legacy = l
        ui.redraw()
      }).catch(() => {
        const none: LegacyFinding[] = []
        legacy = none
      })
    },
    view(frame, area, ui) {
      const t = ui.theme
      const page = { x: area.x + 2, y: area.y + 1, columns: area.columns - 4, rows: area.rows - 1 }
      sectionTitle(frame, page.x, page.y, "Settings", ui, t.bg, truncate(ui.svc.config.file, page.columns - 12))
      const body = { x: page.x, y: page.y + 2, columns: page.columns, rows: page.rows - 2 }
      const [left, right] = split(body, "columns", [-1, -1], 2)
      if (!left || !right) return
      const fi = panel(frame, left, t.raised, t.rule)
      form.draw(frame, { x: fi.x - 1, y: fi.y, columns: fi.columns + 2, rows: fi.rows }, ui, fields(ui), t.raised)

      const pi = panel(frame, right, t.raised, t.rule)
      let y = pi.y
      const row = (k: string, v: string, c = t.text) => {
        if (y >= pi.y + pi.rows) return
        put(frame, pi.x, y, k.padEnd(12), t.faint, t.raised)
        put(frame, pi.x + 12, y++, truncate(v, pi.columns - 12), c, t.raised)
      }
      const head = (label: string) => {
        if (y >= pi.y + pi.rows - 1) return
        put(frame, pi.x, y++, label.toUpperCase(), t.accent, t.raised, { bold: true })
      }

      // 1. The selected setting, explained.
      const f = fields(ui)[form.index]
      if (f) {
        head(f.label)
        for (const line of wrap(DETAILS[f.label] ?? f.hint ?? "", pi.columns)) {
          if (y >= pi.y + pi.rows) break
          put(frame, pi.x, y++, line, t.muted, t.raised)
        }
        y++
      }

      // 2. The installation, at a glance.
      head("This installation")
      const gb = ui.gbench
      row("gbench", gb ? `${gb.capabilities.version} · ${gb.install.bin}` : ui.gbenchError ? `⚠ ${ui.gbenchError}` : "checking…", gb ? t.text : ui.gbenchError ? t.warn : t.faint)
      row("gbtui runs", ui.svc.sandbox.inside ? `inside sandbox ${ui.svc.sandbox.name ?? ""}` : `on this ${process.platform === "darwin" ? "Mac" : "machine"} (not in a sandbox)`)
      ;(["host", "docker", "sbx"] as const).forEach((id, i) => {
        const st = runtimeState(id, ui.runtimes[id])
        const pref = ui.svc.config.settings.runtime === id ? " ★" : ""
        row(i === 0 ? "runtimes" : "", `${st.tone === "ok" ? "●" : "○"} ${id}${pref}  ${st.text}`, st.tone === "ok" ? t.good : st.tone === "setup" ? t.warn : t.faint)
      })
      const runs = ui.runs.list()
      row("results", `${runs.length} run${runs.length === 1 ? "" : "s"} · ${ui.svc.config.resultsDir}`)
      row("config", ui.svc.config.paths.config)
      row("cache", ui.svc.config.paths.cache)
      const pol = loadPolicy(ui.svc.config.paths.config)
      const gates = [...pol.require_approval_for_origins.map((o) => `${o} runs`), ...pol.require_approval_for_runtimes, ...pol.require_approval_for_suite_classes.map((c) => `class ${c}`)]
      row("approvals", !pol.enabled ? "off — agents run without asking" : gates.length ? `asked for ${gates.join(", ")}` : "on, nothing gated", pol.enabled ? t.text : t.warn)
      row("", "edit: gbt policy …", t.faint)
      const skills = SKILL_DIRS.filter((d) => existsSync(join(d, "gbtui", "SKILL.md")))
      row("agent skill", skills.length ? skills.map((d) => d.replace(homedir(), "~")).join(", ") : "not installed — gbt install-skill", skills.length ? t.good : t.warn)
      if (legacy?.length) row("legacy", `${legacy.length} leftover(s) of the Python gbench-tui (${legacy.map((l) => l.kind).join(", ")}) — gbt legacy`, t.warn)
      y++
      if (y < pi.y + pi.rows) put(frame, pi.x, Math.min(y, pi.y + pi.rows - 1), truncate(`theme ${t.label} · t / T on any screen`, pi.columns), t.faint, t.raised)
    },
    keys(key, ui) {
      if (prompt.active) return prompt.keys(key)
      return form.keys(key, fields(ui), prompt)
    },
    help: () => [
      { keys: "↑↓", label: "field" },
      { keys: "←→", label: "change" },
      { keys: "Enter", label: "edit" },
    ],
  }
}
