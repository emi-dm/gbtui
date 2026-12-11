// The single entry point the rest of gbtui uses to talk to gbench.
// Capabilities and catalog are cached per gbench version, so a gbench upgrade
// is picked up automatically on the next start.

import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ensureDir } from "../core/paths.ts"
import { buildArgv, type RunSpec } from "./argv.ts"
import { createCapabilities, type Capabilities } from "./capabilities.ts"
import { mergeProvenance, parseList, type Catalog } from "./catalog.ts"
import { diagnoseBrokenInstall, locateGbench, runGbench, type GbenchInstall } from "./locate.ts"
import { parsePreflight, type PreflightReport } from "./preflight.ts"

/** Changes whenever the gbench executable is reinstalled or upgraded. */
function installStamp(bin: string): string {
  try {
    const real = realpathSync(bin)
    return `${real}@${statSync(real).mtimeMs}`
  } catch {
    return bin
  }
}

export class GbenchMissingError extends Error {
  readonly hint?: string
  constructor(message: string, hint?: string) {
    super(message)
    this.name = "GbenchMissingError"
    this.hint = hint
  }
}

export interface GbenchInfo {
  install: GbenchInstall
  capabilities: Capabilities
  catalog: Catalog
}

interface CacheFile {
  /** Version text plus the executable's identity (git installs all say 0.6.0). */
  key: string
  version: string
  bin: string
  help: string
  list: string
  provenance: string
}

export class GbenchClient {
  readonly cacheDir: string
  private readonly configuredBin?: string
  private info?: GbenchInfo

  constructor(opts: { cacheDir: string; bin?: string }) {
    this.cacheDir = opts.cacheDir
    this.configuredBin = opts.bin
  }

  /** Discovers gbench (once per process). Throws GbenchMissingError with a fix hint. */
  async load(force = false): Promise<GbenchInfo> {
    if (this.info && !force) return this.info
    const install = locateGbench(this.configuredBin)
    if (!install) {
      throw new GbenchMissingError(
        "gbench is not installed",
        'gbt setup  (or: uv tool install --python 3.12 --managed-python "gbench @ git+https://github.com/google-deepmind/gbench" --with transformers)',
      )
    }
    const v = await runGbench(install.bin, ["--version"], { timeoutMs: 60_000 })
    const versionText = `${v.stdout}${v.stderr}`
    if (v.code !== 0) {
      throw new GbenchMissingError(`gbench --version failed (exit ${v.code})`, diagnoseBrokenInstall(versionText))
    }
    const cachePath = join(ensureDir(join(this.cacheDir, "gbench")), "contract.json")
    let cached: CacheFile | undefined
    try {
      cached = JSON.parse(readFileSync(cachePath, "utf8")) as CacheFile
    } catch {
      cached = undefined
    }
    const key = `${versionText.trim()}|${installStamp(install.bin)}`
    if (force || !cached || cached.key !== key) {
      const [help, list, prov] = await Promise.all([
        runGbench(install.bin, ["--help"]),
        runGbench(install.bin, ["--list", "all"]),
        runGbench(install.bin, ["--eval-provenance"]),
      ])
      cached = { key, version: versionText.trim(), bin: install.bin, help: help.stdout, list: list.stdout, provenance: prov.stdout }
      writeFileSync(cachePath, JSON.stringify(cached))
    }
    const capabilities = createCapabilities(cached.version, cached.help)
    const catalog = mergeProvenance(parseList(cached.list), cached.provenance)
    this.info = { install, capabilities, catalog }
    return this.info
  }

  async argv(spec: RunSpec): Promise<string[]> {
    const { capabilities } = await this.load()
    return buildArgv(spec, capabilities)
  }

  /** `gbench … --dry-run`: gbench's own validation of a spec. */
  async dryRun(spec: RunSpec): Promise<{ ok: boolean; output: string }> {
    const { install } = await this.load()
    const r = await runGbench(install.bin, await this.argv({ ...spec, dryRun: true }), { timeoutMs: 180_000 })
    return { ok: r.code === 0, output: `${r.stdout}${r.stderr}` }
  }

  async preflight(spec: RunSpec & { mode: { kind: "preflight" } }): Promise<PreflightReport & { exitCode: number | null; output: string }> {
    const { install, catalog } = await this.load()
    const r = await runGbench(install.bin, await this.argv(spec), { timeoutMs: 600_000 })
    const output = `${r.stdout}${r.stderr}`
    return { ...parsePreflight(output, catalog.suites.map((s) => s.name)), exitCode: r.code, output }
  }

  /** `gbench --merge DIR... --results-dir OUT`: gbench merges shards itself. */
  async merge(dirs: string[], resultsDir: string): Promise<{ ok: boolean; output: string }> {
    const { install, capabilities } = await this.load()
    if (!capabilities.flags.some((f) => f.name === "--merge")) {
      return { ok: false, output: `gbench ${capabilities.version} has no --merge` }
    }
    const r = await runGbench(install.bin, ["--merge", ...dirs, "--results-dir", resultsDir], { timeoutMs: 600_000 })
    return { ok: r.code === 0, output: `${r.stdout}${r.stderr}` }
  }
}
