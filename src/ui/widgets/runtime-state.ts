// One short, actionable line per runtime state, shared by Home, Settings and
// Runtimes: "ready", or what is missing and the command that fixes it.

import type { RuntimeId, RuntimeStatus } from "../../runtime/types.ts"
import type { Frame } from "tui"
import { put } from "../theme/fx.ts"
import { hex, mix, readable, type Rgb, type UiTheme } from "../theme/theme.ts"
import type { SuiteClass } from "../../runtime/types.ts"

export type RuntimeTone = "ok" | "setup" | "off" | "probing"

export function runtimeState(id: RuntimeId, s: RuntimeStatus | undefined): { text: string; tone: RuntimeTone } {
  if (!s) return { text: "probing…", tone: "probing" }
  const r = s.reason
  if (s.available) {
    if (id === "sbx" && /stopped/.test(r)) return { text: "ready · starts on first run", tone: "ok" }
    return { text: "ready", tone: "ok" }
  }
  if (id === "sbx") {
    if (/not installed/.test(r) && /Docker Sandboxes/.test(r)) return { text: "sbx not installed", tone: "off" }
    if (/does not exist/.test(r)) return { text: "no sandbox yet: gbt sbx init", tone: "setup" }
    if (/gbench is not installed/.test(r)) return { text: "sandbox without gbench: gbt sbx init", tone: "setup" }
  }
  if (id === "docker") {
    if (/Cannot connect to the Docker daemon|daemon is not running|Is the docker daemon running/i.test(r)) return { text: "Docker Desktop is off", tone: "setup" }
    if (/not installed|not found|ENOENT/i.test(r)) return { text: "docker not installed", tone: "off" }
    if (/image/i.test(r)) return { text: "no runner image yet: gbt docker build", tone: "setup" }
  }
  return { text: r.split("\n")[0] ?? "not ready", tone: "setup" }
}

// ── Runtime and suite-class colours ────────────────────────────────────────
// Each runtime keeps one hue everywhere (notebook, results, run form) so
// host / docker / sbx are told apart at a glance in every theme; the hue is
// only nudged for contrast against the theme's background.


const RUNTIME_HUE: Record<string, string> = { host: "#f5a524", docker: "#2496ed", sbx: "#b07cff" }

export function runtimeColor(t: UiTheme, id: string): Rgb {
  const h = RUNTIME_HUE[id]
  return h ? readable(hex(h), t.raised, 3.2) : t.muted
}

/** A solid runtime tag, padded to the same width (host · docker · sbx). Returns the x after it. */
export function runtimeBadge(frame: Frame, x: number, y: number, t: UiTheme, id: string | undefined, width = 8): number {
  const name = id || "?"
  const c = runtimeColor(t, name)
  const label = ` ${name} `.padEnd(width)
  put(frame, x, y, label, readableOn(c), c, { bold: true })
  return x + label.length
}

function readableOn(c: Rgb): Rgb {
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? 0x101018 : 0xffffff
}

const CLASS_HUE: Record<SuiteClass, string> = { http: "#3ddc97", linux: "#22c3c9", docker: "#2496ed", special: "#ff5c7a" }
export const CLASS_TEXT: Record<SuiteClass, string> = { http: "http", linux: "bwrap", docker: "grader", special: "kvm" }

export function classColor(t: UiTheme, c: SuiteClass): Rgb {
  return readable(hex(CLASS_HUE[c]), t.raised, 3.2)
}

/** What a suite needs, as a tag: http (runs anywhere, quiet) · bwrap (Linux sandbox) · grader (gbench starts helper containers from images built locally) · kvm. */
export function classBadge(frame: Frame, x: number, y: number, t: UiTheme, c: SuiteClass, bg: Rgb): number {
  const col = classColor(t, c)
  const label = ` ${CLASS_TEXT[c]} `.padEnd(8)
  // http is the common case: tinted, not solid, so the suites that need more stand out.
  if (c === "http") return put(frame, x, y, label, col, mix(bg, col, 0.16))
  return put(frame, x, y, label, readableOn(col), col, { bold: true })
}
