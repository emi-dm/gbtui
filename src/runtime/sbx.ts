// gbench runs inside a Docker Sandboxes (sbx) microVM: Linux with bubblewrap
// and its own Docker daemon, so Linux- and Docker-class suites run without
// handing out the host's Docker socket. The workspace (gbtui's results dir)
// is mounted at the same path. Network rules gbtui adds are always scoped to
// its own sandbox (never global): Hugging Face, the install sources, and the
// endpoints a run talks to — so nothing has to be approved by hand.

import { spawn } from "node:child_process"
import { run } from "../core/proc.ts"
import { toHostGateway, type Launch, type LaunchRequest, type Runtime, type RuntimeStatus } from "./types.ts"

/**
 * Where gbench's grader/harness image builds download from (base images,
 * distro packages, language registries), gathered from gbench's Dockerfiles.
 * Allowed for the gbtui sandbox only, and only once the person accepted the build.
 */
export const BUILD_HOSTS = [
  "**.docker.io", "**.docker.com", "ghcr.io", "pkg-containers.githubusercontent.com",
  "deb.debian.org", "security.debian.org", "snapshot.debian.org", "**.ubuntu.com", "**.launchpad.net", "**.launchpadcontent.net",
  "github.com", "**.github.com", "**.githubusercontent.com",
  "pypi.org", "**.pythonhosted.org", "bootstrap.pypa.io", "astral.sh", "**.astral.sh", "download.pytorch.org", "**.pytorch.org",
  "registry.npmjs.org", "deb.nodesource.com", "nodejs.org", "**.anaconda.com", "**.anaconda.org",
  "sh.rustup.rs", "static.rust-lang.org", "index.crates.io", "static.crates.io",
  "proxy.golang.org", "sum.golang.org", "golang.org", "go.dev", "dl.google.com",
  "repo1.maven.org", "repo.maven.apache.org", "repo.mavenlibs.com", "**.apache.org",
  "rubygems.org", "get.rvm.io", "**.rvm.io", "**.leanprover.org", "releases.lean-lang.org",
] as const

export interface SbxOptions {
  name: string
  /** Workspace mounted into the microVM (gbtui's results directory). */
  workspace: string
  cpus?: number
  memoryGb?: number
}

export class SbxRuntime implements Runtime {
  readonly id = "sbx" as const
  readonly opts: SbxOptions
  constructor(opts: SbxOptions) {
    this.opts = opts
  }

  /** The sandbox's state from `sbx ls` — never starts it (`exec` would). */
  async state(): Promise<"missing" | "running" | "stopped" | "unknown"> {
    const r = await run("sbx", ["--no-input", "ls", "--format", "json"], { timeoutMs: 10_000 })
    if (r.code === 0) {
      try {
        const parsed: unknown = JSON.parse(r.stdout)
        const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? (Object.values(parsed).find(Array.isArray) ?? []) : []
        for (const item of list as Record<string, unknown>[]) {
          const name = String(item.name ?? item.Name ?? item.id ?? "")
          if (name !== this.opts.name) continue
          const status = String(item.status ?? item.Status ?? item.state ?? item.State ?? "").toLowerCase()
          return /run|up|start|active/.test(status) ? "running" : status ? "stopped" : "unknown"
        }
        return "missing"
      } catch {
        // not JSON: fall back to names only
      }
    }
    const q = await run("sbx", ["--no-input", "ls", "-q"], { timeoutMs: 10_000 })
    if (q.code !== 0) return "unknown"
    return q.stdout.split(/\s+/).includes(this.opts.name) ? "unknown" : "missing"
  }

  async probe(): Promise<RuntimeStatus> {
    const version = await run("sbx", ["version"], { timeoutMs: 8000 })
    if (version.spawnError) {
      return { id: "sbx", available: false, reason: "sbx (Docker Sandboxes) is not installed", canRun: none(), details: {} }
    }
    const state = await this.state()
    if (state === "missing") {
      return { id: "sbx", available: false, reason: `sandbox ${this.opts.name} does not exist (gbt sbx init)`, canRun: none(), details: { create: this.createCommand().join(" ") } }
    }
    if (state !== "running") {
      // Probing inside would boot the microVM just to look: don't. It is a Linux
      // VM with its own Docker; gbench --preflight checks the rest at run time.
      return { id: "sbx", available: true, reason: `sandbox ${this.opts.name} is stopped (starts on the first run)`, canRun: { http: true, linux: true, docker: true, special: false }, details: { state } }
    }
    const probe = await run("sbx", ["--no-input", "exec", this.opts.name, "bash", "-c", `export PATH="$PATH:$HOME/.local/bin"; command -v gbench; command -v bwrap; docker info --format '{{.ServerVersion}}' 2>/dev/null`], { timeoutMs: 60_000 })
    const out = probe.stdout
    const hasGbench = /\/gbench\b/.test(out)
    const hasBwrap = /\/bwrap\b/.test(out)
    const hasDocker = /^\d+\.\d+/m.test(out)
    return {
      id: "sbx",
      available: hasGbench,
      reason: hasGbench ? `sandbox ${this.opts.name} (running)` : `gbench is not installed in ${this.opts.name} (gbt sbx init)`,
      canRun: { http: hasGbench, linux: hasGbench && hasBwrap, docker: hasGbench && hasDocker, special: false },
      details: { state, bwrap: hasBwrap ? "yes" : "no", docker: hasDocker ? "yes" : "no" },
    }
  }

  /** Command that creates the sandbox (shown to the user before running it). */
  createCommand(): string[] {
    const args = ["sbx", "--no-input", "create", "shell", this.opts.workspace, "--name", this.opts.name]
    if (this.opts.cpus) args.push("--cpus", String(this.opts.cpus))
    if (this.opts.memoryGb) args.push("--memory", `${this.opts.memoryGb}g`)
    return args
  }

  /** Installs gbench inside the sandbox, outside /tmp (bwrap mounts a fresh /tmp). */
  installCommand(spec: string, python = "3.12"): string[] {
    // uv may already be on PATH (the shell kit ships one) or land in ~/.local/bin: use whichever exists.
    const script = [
      `export PATH="$PATH:$HOME/.local/bin"`,
      "command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh",
      `uv tool install --reinstall --python ${python} --managed-python "${spec}" --with transformers`,
    ].join(" && ")
    return ["sbx", "--no-input", "exec", this.opts.name, "bash", "-lc", script]
  }

  /** Hosts a run needs: Hugging Face (tokenizers, datasets) and each endpoint. */
  networkHosts(endpointUrls: string[], install = false, extra: readonly string[] = []): string[] {
    const hosts = new Set(["huggingface.co", "**.huggingface.co", "**.hf.co", ...(install ? INSTALL_HOSTS : []), ...extra])
    for (const url of endpointUrls) {
      try {
        const u = new URL(url)
        const loop = ["localhost", "127.0.0.1", "0.0.0.0", "host.docker.internal", "[::1]"].includes(u.hostname)
        const port = u.port || (u.protocol === "https:" ? "443" : "80")
        hosts.add(loop ? `localhost:${port}` : u.port ? `${u.hostname}:${port}` : u.hostname)
      } catch {
        // not a URL: nothing to allow
      }
    }
    return [...hosts]
  }

  /** Sandbox-scoped network rule for Hugging Face and the endpoints (never global). */
  allowNetworkCommand(endpointUrls: string | string[], install = false): string[] {
    const urls = (Array.isArray(endpointUrls) ? endpointUrls : [endpointUrls]).filter(Boolean)
    return ["sbx", "--no-input", "policy", "allow", "network", "--sandbox", this.opts.name, this.networkHosts(urls, install).join(",")]
  }

  private allowed = new Set<string>()

  /** Adds the sandbox-scoped rule for hosts not allowed yet in this process. Idempotent. */
  async allowNetwork(endpointUrls: string[], log: (line: string) => void = () => {}, install = false, extra: readonly string[] = []): Promise<boolean> {
    const missing = this.networkHosts(endpointUrls, install, extra).filter((h) => !this.allowed.has(h))
    if (!missing.length) return true
    const cmd = ["--no-input", "policy", "allow", "network", "--sandbox", this.opts.name, missing.join(",")]
    const r = await run("sbx", cmd, { timeoutMs: 20_000 })
    // An identical rule already present is fine; anything else is reported, not fatal
    // (gbench's own preflight then says exactly what it could not reach).
    if (r.code !== 0 && !/already|exists|duplicate/i.test(r.stderr + r.stdout)) {
      log(`sbx policy allow ${missing.join(",")}: ${(r.stderr || r.stdout).trim().split("\n").pop() ?? `exit ${r.code}`}`)
      return false
    }
    log(`sbx network rule for ${this.opts.name}: ${missing.join(", ")}`)
    for (const h of missing) this.allowed.add(h)
    return true
  }

  /**
   * Gets the sandbox ready in one go: create it (if missing), allow its network
   * (sandbox-scoped), install gbench (if missing, or always with reinstall).
   * Streams each command and its output to `onLine`.
   */
  async setup(o: { spec: string; endpointUrls: string[]; reinstall?: boolean; onLine?: (line: string) => void }): Promise<{ created: boolean; installed: boolean; network: string[] }> {
    const say = o.onLine ?? (() => {})
    const state = await this.state()
    let created = false
    if (state === "missing") {
      const c = this.createCommand()
      const code = await streamCmd(c, say)
      if (code !== 0) throw new Error(`failed: ${c.join(" ")} (exit ${code})`)
      created = true
    } else say(`sandbox ${this.opts.name} exists (${state})`)
    const rule = this.allowNetworkCommand(o.endpointUrls, true)
    say(`$ ${rule.join(" ")}`)
    if (!(await this.allowNetwork(o.endpointUrls, say, true))) throw new Error(`could not add the network rule: ${rule.join(" ")}`)
    let installed = false
    const has = o.reinstall ? undefined : await run("sbx", ["--no-input", "exec", this.opts.name, "bash", "-lc", 'export PATH="$PATH:$HOME/.local/bin"; command -v gbench && gbench --version'], { timeoutMs: 120_000 })
    if (has && has.code === 0 && /gbench/.test(has.stdout)) say(`gbench already installed: ${has.stdout.trim().split("\n").pop() ?? ""}`)
    else {
      const i = this.installCommand(o.spec)
      const code = await streamCmd(i, say)
      if (code !== 0) throw new Error(`failed: ${i.join(" ")} (exit ${code})`)
      installed = true
    }
    return { created, installed, network: this.networkHosts(o.endpointUrls, true) }
  }

  async prepare(ctx: { endpointUrls: string[]; log: (line: string) => void }): Promise<void> {
    await this.allowNetwork(ctx.endpointUrls, ctx.log)
  }

  launch(req: LaunchRequest, baseEnv: NodeJS.ProcessEnv): Launch {
    const args = ["--no-input", "exec", "-w", this.opts.workspace]
    for (const [k, v] of Object.entries(req.env)) args.push("-e", `${k}=${v}`)
    // Bare -e NAME takes the value from this process's environment.
    for (const k of req.secretNames) args.push("-e", k)
    // gbench records its PID in the workspace so cancel can signal exactly it.
    const pidFile = `${this.opts.workspace}/.gbtui-${req.runId}.pid`
    args.push("-e", "PYTHONUNBUFFERED=1", "-e", `GBTUI_PIDFILE=${pidFile}`, this.opts.name, "bash", "-lc", 'export PATH="$PATH:$HOME/.local/bin"; echo $$ > "$GBTUI_PIDFILE"; exec gbench "$@"', "gbench", ...req.argv)
    return { file: "sbx", args, env: { ...baseEnv }, handle: pidFile }
  }

  mapEndpoint(url: string): string {
    return toHostGateway(url)
  }

  async cancel(launch: Launch): Promise<void> {
    // Killing `sbx exec` ends the session; also stop the gbench it started inside
    // (only that process: its PID file, never a pattern match).
    if (!launch.handle) return
    const script = 'p=$(cat "$1" 2>/dev/null) && kill -TERM -- "-$p" 2>/dev/null || kill -TERM "$p" 2>/dev/null; rm -f "$1"'
    await run("sbx", ["--no-input", "exec", this.opts.name, "sh", "-c", script, "sh", launch.handle], { timeoutMs: 20_000 })
  }
}

/** Where `gbt sbx init` downloads uv, Python and gbench from. */
const INSTALL_HOSTS = ["astral.sh", "**.astral.sh", "pypi.org", "files.pythonhosted.org", "github.com", "**.githubusercontent.com"]

function streamCmd(cmd: string[], onLine: (line: string) => void): Promise<number> {
  onLine(`$ ${cmd.join(" ")}`)
  return new Promise((resolve) => {
    const child = spawn(cmd[0] as string, cmd.slice(1), { stdio: ["ignore", "pipe", "pipe"] })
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
      resolve(code ?? 1)
    })
    child.on("error", () => resolve(127))
  })
}

function none() {
  return { http: false, linux: false, docker: false, special: false }
}
