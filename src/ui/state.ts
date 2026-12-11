// UI state shared by every screen: services, theme, runs, live runs
// (in-process handle + heartbeats from other gbtui processes), toasts and the
// screen stack with its transition.

import { createSpring, createTransition, easeOut, type Frame, type Key, type Rect } from "tui"
import type { Catalog } from "../gbench/catalog.ts"
import type { GbenchInfo } from "../gbench/client.ts"
import { listHeartbeats, type Heartbeat } from "../core/active.ts"
import { Jobs, type Job } from "../core/jobs.ts"
import { eventsFile, readEvents, type GbtEvent } from "../core/events.ts"
import type { RunHandle } from "../core/runner.ts"
import { memoryUsage } from "../core/mem/sysmem.ts"
import { RunIndex } from "../core/runs.ts"
import type { Services } from "../core/services.ts"
import type { RuntimeId, RuntimeStatus } from "../runtime/types.ts"
import type { ThemeName } from "./theme/palettes.ts"
import { buildTheme, isThemeName, type UiTheme } from "./theme/theme.ts"

export interface HelpEntry {
  keys: string
  label: string
}

export interface Screen {
  id: string
  title: string
  view(frame: Frame, area: Rect, ui: UiState): void
  /** Drawn after view, whatever path view took (dialogs, prompts). */
  overlay?(frame: Frame, area: Rect, ui: UiState): void
  keys?(key: Key, ui: UiState, frame: Frame): boolean
  help?(ui: UiState): HelpEntry[]
  enter?(ui: UiState): void
  leave?(ui: UiState): void
  /** True while a text field owns the keyboard (global shortcuts pause). */
  capturing?(ui: UiState): boolean
}

export type ToastKind = "info" | "good" | "warn" | "bad"

export interface Toast {
  id: number
  text: string
  kind: ToastKind
  at: number
  ttl: number
}

type Spring = ReturnType<typeof createSpring>
type Transition = ReturnType<typeof createTransition>

export class UiState {
  readonly svc: Services
  theme: UiTheme
  readonly runs: RunIndex
  readonly jobs: Jobs
  catalog?: Catalog
  gbench?: GbenchInfo
  gbenchError?: string
  gbenchHint?: string
  runtimes: Partial<Record<RuntimeId, RuntimeStatus>> = {}
  heartbeats: Heartbeat[] = []
  pending: Job[] = []
  local?: RunHandle
  toasts: Toast[] = []
  stack: Screen[] = []
  transition: Transition = createTransition(1, { duration: 220, easing: easeOut })
  /** Direction of the last navigation: +1 push, -1 pop. */
  direction = 1
  reduced: boolean
  memHistory: number[] = []
  /** The lab notebook: recent events from every gbtui process. */
  events: GbtEvent[] = []
  private eventsOffset = -1
  redraw: () => void = () => {}
  exit: () => void = () => {}
  private toastSeq = 0
  private springs = new Map<string, Spring>()
  private beatSig = ""
  private ambientTimer?: ReturnType<typeof setTimeout>
  private memAt = 0
  private memBusy = false

  constructor(svc: Services) {
    this.svc = svc
    const t = svc.config.settings.theme
    this.theme = buildTheme(isThemeName(t) ? t : "aurora")
    this.runs = new RunIndex(svc.config.resultsDir)
    this.jobs = new Jobs(svc.config.paths.cache)
    this.reduced = svc.config.settings.reducedMotion || svc.env.GBTUI_REDUCED_MOTION === "1" || !!svc.env.NO_COLOR
  }

  get screen(): Screen | undefined {
    return this.stack[this.stack.length - 1]
  }

  push(s: Screen): void {
    this.screen?.leave?.(this)
    this.stack.push(s)
    this.direction = 1
    this.animateNav()
    s.enter?.(this)
    this.redraw()
  }

  pop(): void {
    if (this.stack.length <= 1) return
    this.stack.pop()?.leave?.(this)
    this.direction = -1
    this.animateNav()
    this.screen?.enter?.(this)
    this.redraw()
  }

  /** Replaces the whole stack (e.g. jump to a top-level section). */
  goto(s: Screen): void {
    while (this.stack.length > 1) this.stack.pop()?.leave?.(this)
    this.push(s)
  }

  private animateNav(): void {
    if (this.reduced) return
    this.transition.set(0)
    this.transition.to(1)
  }

  toast(text: string, kind: ToastKind = "info", ttl = 4200): void {
    this.toasts.push({ id: ++this.toastSeq, text, kind, at: Date.now(), ttl })
    if (this.toasts.length > 4) this.toasts.shift()
    this.redraw()
  }

  /** A spring keyed by name, created on first use (selection glides, counters). */
  spring(key: string, initial: number, stiffness = 260, damping = 28): Spring {
    let s = this.springs.get(key)
    if (!s) {
      s = createSpring(initial, { stiffness, damping })
      this.springs.set(key, s)
    }
    return s
  }

  /**
   * Ambient motion (spinners, pulses) asks for its next frame here instead of
   * frame.animate(): at most ~10 redraws a second, so an idle screen doesn't
   * flood the terminal with output.
   */
  ambient(): void {
    if (this.reduced || this.ambientTimer) return
    this.ambientTimer = setTimeout(() => {
      this.ambientTimer = undefined
      this.redraw()
    }, 100)
  }

  /** Animated value: snaps when reduced motion is on. */
  anim(frame: Frame, key: string, target: number, stiffness?: number, damping?: number): number {
    const s = this.spring(key, target, stiffness, damping)
    if (s.target !== target) s.to(target)
    if (this.reduced) {
      s.set(target)
      return target
    }
    return s.update(frame)
  }

  setTheme(name: ThemeName, persist = true): void {
    this.theme = buildTheme(name)
    if (persist) void this.svc.config.update((s) => {
      s.theme = name
    })
    this.redraw()
  }

  async loadGbench(force = false): Promise<void> {
    try {
      this.gbench = await this.svc.gbench.load(force)
      this.catalog = this.gbench.catalog
      this.runs.setCatalog(this.catalog)
      this.gbenchError = undefined
    } catch (e) {
      const err = e as Error & { hint?: string }
      this.gbenchError = err.message
      this.gbenchHint = err.hint
    }
    this.redraw()
  }

  async probeRuntimes(force = false): Promise<void> {
    this.runtimes = await this.svc.probe(undefined, force)
    this.redraw()
  }

  /** Events in the last minute. */
  get eventsPerMin(): number {
    const since = Date.now() - 60_000
    return this.events.filter((e) => Date.parse(e.ts) > since).length
  }

  private pollEvents(): boolean {
    const file = eventsFile(this.svc.config.paths.cache)
    if (this.eventsOffset < 0) {
      // First read: keep only the tail.
      const all = readEvents(file)
      this.events = all.events.slice(-200)
      this.eventsOffset = all.nextByte
      return true
    }
    const r = readEvents(file, this.eventsOffset)
    this.eventsOffset = r.nextByte
    if (!r.events.length) return false
    this.events = [...this.events, ...r.events].slice(-200)
    return true
  }

  /** Polls heartbeats, approvals and host memory; redraws only on change. */
  poll(): void {
    if (this.pollEvents()) this.redraw()
    const beats = listHeartbeats(this.svc.config.paths.cache)
    const pending = this.jobs.pendingApprovals()
    const sig = beats.map((b) => `${b.run_id}:${b.updated}:${b.outcome ?? ""}`).join("|") + `#${pending.map((p) => p.job_id).join(",")}`
    // Memory: measured the OS's way (vm_stat / MemAvailable), every 5 s, off the frame path.
    if (!this.memBusy && Date.now() - this.memAt > 5000) {
      this.memBusy = true
      this.memAt = Date.now()
      void memoryUsage().then((m) => {
        this.memBusy = false
        this.memHistory.push(m.used)
        if (this.memHistory.length > 120) this.memHistory.shift()
        this.redraw()
      }, () => {
        this.memBusy = false
      })
    }
    if (sig !== this.beatSig) {
      if (pending.length > this.pending.length) this.toast(`${pending.length - this.pending.length} run(s) waiting for your approval — press a`, "warn", 8000)
      this.beatSig = sig
      this.heartbeats = beats
      this.pending = pending
      this.redraw()
    }
    const now = Date.now()
    const before = this.toasts.length
    this.toasts = this.toasts.filter((t) => now - t.at < t.ttl)
    if (this.toasts.length !== before) this.redraw()
  }

  /** The run to spotlight: the in-process one, else the newest heartbeat. */
  get liveRun(): Heartbeat | undefined {
    return this.heartbeats.find((h) => !h.finished) ?? this.heartbeats[0]
  }
}
