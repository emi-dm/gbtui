// Infrastructure some suites need before they can run: grader/harness images
// that gbench builds from its own repository and never pulls. Before a run,
// gbtui asks gbench's preflight — in the runtime the run will use — which of
// the selected suites are missing something, and lists the images to build.
// Nothing is built without the user's consent (TUI: y; CLI: a prompt or
// --build-images). Images are built where gbench will look for them:
//   host / docker → the host's Docker daemon
//   sbx           → the sandbox's own Docker daemon, inside the microVM
// from a checkout of gbench at the exact commit that is installed there.

import { spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { RunMode } from "../gbench/argv.ts"
import type { DockerRuntime } from "../runtime/docker.ts"
import { BUILD_HOSTS, type SbxRuntime } from "../runtime/sbx.ts"
import type { RuntimeId } from "../runtime/types.ts"
import { suitesOf, type RunRequest } from "./runner.ts"
import type { Services } from "./services.ts"

export const GBENCH_REPO = "https://github.com/google-deepmind/gbench"

/** One image to build: `docker build -t tag -f dockerfile context` from the gbench repo root (or a piped two-step build). */
export interface ImageBuild {
  tag: string
  dockerfile: string
  context: string
  /** multipl_e-style: build `tag` from the output of running `source` (`docker run --rm source | docker build -t tag -`). */
  pipeFrom?: string
  suites: string[]
}

/** Something gbtui cannot do for you (a dataset checkout, a key, /dev/kvm…): shown, not run. */
export interface ManualStep {
  suites: string[]
  text: string
}

export interface InfraPlan {
  runtime: RuntimeId
  /** Where images get built (a person-readable place). */
  where: string
  gbenchVersion?: string
  commit?: string
  builds: ImageBuild[]
  manual: ManualStep[]
  /** Suites whose check failed only on images gbtui can build. */
  buildable: string[]
  checked: string[]
  error?: string
}

const SNIPPET = [
  // gbench's run_preflight checks in parallel threads, which can deadlock on
  // lazy imports when called outside its CLI: check one suite at a time.
  "import json,sys",
  "from importlib import metadata",
  "from gbench.smoke import check_suite, check_docker",
  "suites=[s for s in sys.argv[1].split(',') if s]",
  "base=(sys.argv[2] if len(sys.argv)>2 else '') or None",
  "checks=[]",
  "d=check_docker(); d.kind='global'; checks.append(d.__dict__)",
  // Requirements gbench only enforces once the suite starts (its preflight
  // passes them): call gbench's own checks so the message is gbench's.
  "import importlib",
  "EXTRA={'cyberseceval':('gbench.runners.eval_suites.cyberseceval','check_icd_image'),",
  "       'codeforces':('gbench.runners.eval_suites.codeforces','_require_generated_tests_mirror')}",
  "for s in suites:",
  "  c=check_suite(s, base); c.kind='suite'",
  "  if c.ok and s in EXTRA:",
  "    try:",
  "      getattr(importlib.import_module(EXTRA[s][0]), EXTRA[s][1])()",
  "    except AttributeError:",
  "      pass",
  "    except Exception as e:",
  "      c.ok=False; c.reason=str(e)",
  "  checks.append(c.__dict__)",
  "try:",
  "  commit=json.loads(metadata.distribution('gbench').read_text('direct_url.json') or '{}').get('vcs_info',{}).get('commit_id')",
  "except Exception:",
  "  commit=None",
  "print('GBTUI_PREFLIGHT '+json.dumps({'report':{'checks':checks},'commit':commit,'version':metadata.version('gbench')},default=str))",
].join("\n")

// gbench's own Python sits next to its entry point (uv tool layout) in every runtime.
const RUN_PY = 'G=$(command -v gbench || echo "$HOME/.local/bin/gbench"); PY="$(dirname "$(readlink -f "$G")")/python"; exec "$PY" -c "$1" "$2" "$3"'

export interface Check {
  name: string
  ok: boolean
  reason?: string
  kind?: string
  fatal?: boolean
}

function capture(file: string, args: string[], timeoutMs = 180_000): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"] })
    let out = ""
    child.stdout?.on("data", (d: Buffer) => (out += d.toString("utf8")))
    child.stderr?.on("data", (d: Buffer) => (out += d.toString("utf8")))
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs)
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ code, out })
    })
    child.on("error", (e) => {
      clearTimeout(timer)
      resolve({ code: null, out: e.message })
    })
  })
}

/** A bash script run where `runtime` runs gbench (for docker: a throwaway container that sees the host's daemon). */
function inRuntime(svc: Services, runtime: RuntimeId, script: string, args: string[]): [string, string[]] {
  if (runtime === "sbx") return ["sbx", ["--no-input", "exec", (svc.runtimes.sbx as SbxRuntime).opts.name, "bash", "-c", script, "bash", ...args]]
  if (runtime === "docker") {
    const image = (svc.runtimes.docker as DockerRuntime).opts.image
    return ["docker", ["run", "--rm", "-v", "/var/run/docker.sock:/var/run/docker.sock", "--entrypoint", "bash", image, "-c", script, "bash", ...args]]
  }
  return ["bash", ["-c", `export PATH="$PATH:$HOME/.local/bin"; ${script}`, "bash", ...args]]
}

const BUILD = /docker build -t (\S+) -f (\S+?) (\S+?)(?=[`'".;,)]*(?:\s|$))/g
const PIPE = /docker run --rm (\S+) \| docker build -t (\S+) -/

/** Images to build and manual steps, from gbench's preflight checks. */
export function parseChecks(checks: Check[]): Pick<InfraPlan, "builds" | "manual" | "buildable"> {
  const builds = new Map<string, ImageBuild>()
  const manual: ManualStep[] = []
  const buildable: string[] = []
  for (const c of checks) {
    if (c.ok) continue
    const reason = (c.reason ?? "").replace(/\s+/g, " ").trim()
    if (c.kind === "global") {
      // Only the ones that stop suites matter here (a missing key, no Docker daemon).
      if (c.fatal || /GEMINI_API_KEY/.test(reason)) manual.push({ suites: [], text: `${c.name}: ${reason}` })
      continue
    }
    const found: ImageBuild[] = []
    const pipe = reason.match(PIPE)
    for (const m of reason.matchAll(BUILD)) {
      const [, tag, dockerfile, context] = m as unknown as [string, string, string, string]
      // A context outside the gbench repo (e.g. /path/to/LiveBench) needs a checkout first: manual.
      if (context.startsWith("/") || context.includes("<") || dockerfile.startsWith("/")) continue
      found.push({ tag, dockerfile, context, suites: [c.name] })
    }
    if (pipe) {
      const [, source, tag] = pipe as unknown as [string, string, string]
      const src = found.find((b) => b.tag === source)
      if (src) found.push({ tag, dockerfile: src.dockerfile, context: src.context, pipeFrom: source, suites: [c.name] })
    }
    for (const b of found.filter((x, i) => found.findIndex((y) => y.tag === x.tag) === i)) {
      const prev = builds.get(b.tag)
      if (prev) {
        if (!prev.suites.includes(c.name)) prev.suites.push(c.name)
      }
      else builds.set(b.tag, b)
    }
    // Anything else the reason asks for is left to the person (and still shown).
    const extra = /git clone|git -C|GBENCH_[A-Z_]+_DIR|export |pip install|\/dev\/kvm|GEMINI_API_KEY|lfs pull|hf download|bubblewrap|not installed/i.test(reason)
    if (!found.length || extra) manual.push({ suites: [c.name], text: reason.length > 400 ? `${reason.slice(0, 397)}…` : reason })
    else buildable.push(c.name)
  }
  return { builds: [...builds.values()], manual, buildable }
}

function suitesNeedingCheck(mode: RunMode, catalog?: Parameters<typeof suitesOf>[1]): string[] {
  if (mode.kind !== "evals" && mode.kind !== "preflight") return []
  // Every suite: gbtui's runtime classes don't track which suites need an image
  // (bfcl is HTTP for the model, yet grades in a local image). gbench's check is ~1 s.
  return suitesOf(mode, catalog)
}

/**
 * What the run's suites still need in the runtime it will use. Undefined for runs
 * without eval suites (no process is started).
 */
export async function checkInfra(svc: Services, req: RunRequest): Promise<InfraPlan | undefined> {
  const info = await svc.gbench.load()
  const suites = suitesNeedingCheck(req.mode, info.catalog)
  if (!suites.length) return undefined
  const plan = await svc.runner.plan(req)
  const runtime = plan.selection.runtime
  const where = runtime === "sbx" ? `the ${(svc.runtimes.sbx as SbxRuntime).opts.name} sandbox's Docker` : "this machine's Docker"
  // Some checks (bfcl) only look at their image when given the endpoint: the
  // endpoint itself, as this runtime reaches it (not the adapter, not running yet).
  const base = svc.runtimes[runtime].mapEndpoint(req.endpoint.baseUrl)
  if (runtime === "sbx") await (svc.runtimes.sbx as SbxRuntime).allowNetwork([req.endpoint.baseUrl])
  const pre = await preflightIn(svc, runtime, suites, base)
  if ("error" in pre) return { runtime, where, builds: [], manual: [], buildable: [], checked: suites, error: pre.error }
  return { runtime, where, gbenchVersion: pre.version, commit: pre.commit, checked: suites, ...parseChecks(pre.checks) }
}

export interface PreflightChecks {
  checks: Check[]
  version?: string
  commit?: string
}

/**
 * gbench's own per-suite checks (gbench.smoke.check_suite, check_docker, and
 * the checks gbench only runs when a suite starts), run with gbench's
 * interpreter inside `runtime`. Part of gbtui's contract with gbench: the
 * contract tests call this against the installed gbench.
 */
export async function preflightIn(svc: Services, runtime: RuntimeId, suites: string[], baseUrl = ""): Promise<PreflightChecks | { error: string }> {
  const [file, args] = inRuntime(svc, runtime, RUN_PY, [SNIPPET, suites.join(","), baseUrl])
  const r = await capture(file, args)
  const line = r.out.split("\n").find((l) => l.startsWith("GBTUI_PREFLIGHT "))
  if (!line) return { error: `could not run gbench's preflight in ${runtime}: ${r.out.trim().split("\n").pop() ?? `exit ${r.code}`}` }
  const parsed = JSON.parse(line.slice("GBTUI_PREFLIGHT ".length)) as { report: { checks: Check[] }; commit?: string; version?: string }
  return { checks: parsed.report.checks, version: parsed.version, commit: parsed.commit ?? undefined }
}

/** The shell steps that build the images (also shown to the person before they accept). */
export function buildScript(plan: InfraPlan, srcDir: string): string {
  const ref = plan.commit ?? (plan.gbenchVersion ? `v${plan.gbenchVersion}` : "HEAD")
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
  const lines = [
    "set -euo pipefail",
    `SRC=${srcDir.startsWith("~") ? `"$HOME${srcDir.slice(1)}"` : q(srcDir)}`,
    `if [ ! -d "$SRC/.git" ]; then git clone --quiet --filter=blob:none --no-checkout ${GBENCH_REPO} "$SRC"; fi`,
    `git -C "$SRC" fetch --quiet origin ${q(ref)} 2>/dev/null || true`,
    // The whole tree at that commit, even if the folder was left partial or edited.
    `git -C "$SRC" -c advice.detachedHead=false checkout --quiet --force ${q(ref)}`,
    `git -C "$SRC" reset --quiet --hard ${q(ref)}`,
    `cd "$SRC"`,
  ]
  for (const b of plan.builds) {
    lines.push(`echo ">>> building ${b.tag} (for ${b.suites.join(", ")})"`)
    if (b.pipeFrom) lines.push(`docker run --rm ${q(b.pipeFrom)} | docker build -t ${q(b.tag)} -`)
    else lines.push(`docker build -t ${q(b.tag)} -f ${q(b.dockerfile)} ${q(b.context)}`)
  }
  lines.push('echo ">>> all images built"')
  return lines.join("\n")
}

/** Where the gbench checkout lives for builds in this runtime. */
export function sourceDir(svc: Services, plan: InfraPlan): string {
  const ref = (plan.commit ?? plan.gbenchVersion ?? "head").slice(0, 12)
  if (plan.runtime === "sbx") return `~/.cache/gbtui/gbench-src/${ref}`
  const dir = join(svc.config.paths.cache, "gbench-src")
  mkdirSync(dir, { recursive: true })
  return join(dir, ref)
}

/** Builds every image in the plan, streaming output to `onLine`. Resolves true when all were built. */
export async function buildImages(svc: Services, plan: InfraPlan, onLine: (line: string) => void): Promise<boolean> {
  if (!plan.builds.length) return true
  // sbx: inside the microVM (its own Docker). host and docker: the host's daemon.
  const script = buildScript(plan, sourceDir(svc, plan))
  const [file, args] = plan.runtime === "sbx" ? inRuntime(svc, "sbx", script, []) : ["bash", ["-c", script]]
  if (plan.runtime === "sbx") await (svc.runtimes.sbx as SbxRuntime).allowNetwork([], onLine, true, BUILD_HOSTS)
  return new Promise((resolve) => {
    const child = spawn(file, args as string[], { stdio: ["ignore", "pipe", "pipe"] })
    let buf = ""
    const feed = (d: Buffer) => {
      buf += d.toString("utf8")
      const parts = buf.split(/\r\n|\n|\r/)
      buf = parts.pop() ?? ""
      for (const p of parts) if (p.trim()) onLine(p)
    }
    child.stdout?.on("data", feed)
    child.stderr?.on("data", feed)
    child.on("close", (code) => {
      if (buf.trim()) onLine(buf)
      resolve(code === 0)
    })
    child.on("error", (e) => {
      onLine(e.message)
      resolve(false)
    })
  })
}

/** One-paragraph summary for prompts and errors. */
export function describePlan(plan: InfraPlan): string {
  const lines: string[] = []
  if (plan.builds.length) {
    lines.push(`${plan.builds.length} image(s) to build in ${plan.where} (from gbench ${plan.commit?.slice(0, 8) ?? plan.gbenchVersion ?? ""}):`)
    for (const b of plan.builds) lines.push(`  • ${b.tag}  ← ${b.suites.join(", ")}`)
  }
  if (plan.manual.length) {
    lines.push("Needs a manual step (gbtui does not do these):")
    for (const m of plan.manual) lines.push(`  • ${m.suites.length ? `${m.suites.join(", ")}: ` : ""}${m.text}`)
  }
  return lines.join("\n")
}
