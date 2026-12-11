// gbtui settings (~/.config/gbtui/config.json). Loading is tolerant: unknown
// keys are kept untouched, missing ones take defaults, a corrupt file is
// backed up instead of crashing the app.

import { copyFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import type { RuntimePreference } from "../runtime/select.ts"
import { readJsonFile, writeJsonAtomic } from "./fsx.ts"
import { withLock } from "./lock.ts"
import { ensureDir, resolvePaths, type Paths } from "./paths.ts"

export type Provider = "ollama" | "lmstudio" | "llamacpp" | "vllm" | "sglang" | "docker-model" | "openai-compatible"

export interface Endpoint {
  name: string
  baseUrl: string
  /** Id the endpoint serves (what you type). */
  model: string
  servedModelId?: string
  /** Hugging Face repo or local dir; resolved automatically when empty. */
  tokenizer?: string
  tokenizerSource?: string
  tokenizerConfidence?: "exact" | "fingerprint" | "heuristic" | "manual"
  /** Only ever set by an explicit user choice: lets gbench run the tokenizer's Python code. */
  tokenizerTrustRemoteCode?: boolean
  provider?: Provider
  quant?: string
  capabilities?: string[]
  contextLength?: number
  parameterCount?: number
  /** Canonical HF repo for memory estimates (usually the tokenizer repo). */
  hfRepo?: string
  /** NAME of the env var holding the API key (never the key itself). */
  apiKeyEnv?: string
  /** Local GGUF file gbtui serves with llama-server. */
  gguf?: string
  ctx?: number
  parallel?: number
  extraArgs?: string
  notes?: string
  /** Reasoning tokens allowed per reply when thinking is on (gbtui's endpoint adapter enforces it); unset = no limit. */
  reasoningBudget?: number
  /** Text appended to the reasoning when the budget runs out, before the model answers. */
  reasoningEndMessage?: string
}

export interface RunDefaults {
  kind: "evals" | "golden" | "quality" | "performance"
  suites: string[]
  goldenTasks: string[]
  limit?: number
  maxOutputTokens: number
  thinking: boolean
  temperature?: number
  concurrency?: number
  suiteTimeout?: number
  perfProfile: "personal" | "serving" | "stress" | "full"
  skipExisting: boolean
}

export interface Settings {
  version: 1
  endpoints: Endpoint[]
  active?: string
  theme: string
  resultsDir?: string
  gbenchBin?: string
  runtime: RuntimePreference
  docker: { image: string; memoryGb: number; cpus: number; mountSocket: boolean }
  sbx: { name: string; cpus: number; memoryGb: number }
  /** Non-secret GBENCH_* knobs passed to every run. */
  gbenchEnv: Record<string, string>
  run: RunDefaults
  notifyOnFinish: boolean
  onCompleteHook?: string
  referenceDb?: string
  reducedMotion: boolean
  /** gbtui's endpoint adapter (reasoning budget, Ollama thinking switch): port it listens on (127.0.0.1). */
  adapter: { port: number; ollamaThinkingFix: boolean }
  /** The opening animation (~1.2 s, any key skips it). */
  intro: boolean
  [extra: string]: unknown
}

export function defaultSettings(): Settings {
  return {
    version: 1,
    endpoints: [],
    theme: "aurora",
    runtime: "auto",
    docker: { image: "gbtui/gbench:latest", memoryGb: 4, cpus: 4, mountSocket: false },
    sbx: { name: "gbtui-runner", cpus: 4, memoryGb: 8 },
    gbenchEnv: {},
    run: {
      kind: "evals",
      suites: ["gsm8k"],
      goldenTasks: [],
      limit: 20,
      maxOutputTokens: 64000,
      thinking: false,
      concurrency: 2,
      suiteTimeout: 3600,
      perfProfile: "personal",
      skipExisting: false,
    },
    notifyOnFinish: true,
    reducedMotion: false,
    adapter: { port: 11439, ollamaThinkingFix: true },
    intro: true,
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/** Deep-merges `over` onto `base` (objects only; arrays and scalars replace). */
function merge<T>(base: T, over: unknown): T {
  if (!isObj(base) || !isObj(over)) return (over === undefined ? base : (over as T))
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? merge((base as Record<string, unknown>)[k], v) : v
  return out as T
}

export class Config {
  readonly paths: Paths
  readonly file: string
  settings: Settings

  constructor(paths: Paths = resolvePaths()) {
    this.paths = paths
    this.file = join(paths.config, "config.json")
    this.settings = this.read()
  }

  private read(): Settings {
    if (!existsSync(this.file)) return defaultSettings()
    const raw = readJsonFile<unknown>(this.file)
    if (!isObj(raw)) {
      copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`)
      return defaultSettings()
    }
    const s = merge(defaultSettings(), raw)
    s.endpoints = Array.isArray(raw.endpoints) ? raw.endpoints.filter(isObj).filter((e) => typeof e.name === "string" && typeof e.baseUrl === "string") as unknown as Endpoint[] : []
    return s
  }

  reload(): Settings {
    this.settings = this.read()
    return this.settings
  }

  get resultsDir(): string {
    return ensureDir(this.settings.resultsDir ?? this.paths.results)
  }

  /** Applies a change under the config lock, re-reading first so concurrent writers don't clobber each other. */
  async update(change: (s: Settings) => void): Promise<Settings> {
    ensureDir(this.paths.config)
    return withLock(join(this.paths.config, "config.lock"), () => {
      const fresh = this.read()
      change(fresh)
      writeJsonAtomic(this.file, fresh)
      this.settings = fresh
      return fresh
    })
  }

  endpoint(name?: string): Endpoint | undefined {
    const n = name ?? this.settings.active
    return this.settings.endpoints.find((e) => e.name === n) ?? (name ? undefined : this.settings.endpoints[0])
  }

  async upsertEndpoint(ep: Endpoint, makeActive = false): Promise<void> {
    await this.update((s) => {
      const i = s.endpoints.findIndex((e) => e.name === ep.name)
      if (i >= 0) s.endpoints[i] = ep
      else s.endpoints.push(ep)
      if (makeActive || !s.active) s.active = ep.name
    })
  }

  async removeEndpoint(name: string): Promise<boolean> {
    let removed = false
    await this.update((s) => {
      const before = s.endpoints.length
      s.endpoints = s.endpoints.filter((e) => e.name !== name)
      removed = s.endpoints.length !== before
      if (s.active === name) s.active = s.endpoints[0]?.name
    })
    return removed
  }
}

/** A filesystem-safe endpoint name derived from a model id. */
export function endpointNameFor(model: string, taken: readonly string[] = []): string {
  const base = model.replace(/^hf\.co\//, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "endpoint"
  let name = base
  for (let i = 2; taken.includes(name); i++) name = `${base}-${i}`
  return name
}
