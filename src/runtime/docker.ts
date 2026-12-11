// gbench runs in an ephemeral Linux container built from gbtui's own image.
// Paths are mounted at the SAME location as on the host, so docker-out-of-
// docker suites (which bind-mount the run directory into their own
// containers) find their files. The Docker socket is opt-in: it is equivalent
// to root on the host.

import { readlinkSync } from "node:fs"
import { existsSync } from "node:fs"
import { platform } from "node:os"
import { run } from "../core/proc.ts"
import { probeDockerDaemon } from "./host.ts"
import { toHostGateway, type Launch, type LaunchRequest, type Runtime, type RuntimeStatus } from "./types.ts"

export interface DockerOptions {
  image: string
  memoryGb?: number
  cpus?: number
  /** Mount /var/run/docker.sock so Docker-class suites can run (grants host root). */
  mountSocket?: boolean
}

const PROXY_VARS = ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy"]

export function containerName(runId: string): string {
  return `gbtui-${runId}`.replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 63)
}

export class DockerRuntime implements Runtime {
  readonly id = "docker" as const
  readonly opts: DockerOptions
  constructor(opts: DockerOptions) {
    this.opts = opts
  }

  async imageExists(): Promise<boolean> {
    return (await this.inspectImage()).exists
  }

  /** Whether the image is there, and whether it carries the Docker CLI (label set by gbtui's Dockerfile). */
  async inspectImage(): Promise<{ exists: boolean; dockerCli: boolean }> {
    const r = await run("docker", ["image", "inspect", this.opts.image, "--format", "{{json .Config.Labels}}"], { timeoutMs: 8000 })
    if (r.code !== 0) return { exists: false, dockerCli: false }
    let labels: Record<string, string> = {}
    try {
      labels = JSON.parse(r.stdout.trim() || "null") ?? {}
    } catch {
      // no labels
    }
    return { exists: true, dockerCli: labels["gbtui.docker-cli"] === "1" }
  }

  async probe(): Promise<RuntimeStatus> {
    const daemon = await probeDockerDaemon()
    const img = daemon.ok ? await this.inspectImage() : { exists: false, dockerCli: false }
    const image = img.exists
    const available = daemon.ok && image
    const dockerSuites = available && this.opts.mountSocket === true && img.dockerCli
    return {
      id: "docker",
      available,
      reason: !daemon.ok ? daemon.reason : image ? `runner image ${this.opts.image}` : `runner image ${this.opts.image} is not built (gbt docker build)`,
      canRun: { http: available, linux: available, docker: dockerSuites, special: false },
      details: {
        daemon: daemon.reason,
        "runner image": this.opts.image,
        socket: this.opts.mountSocket ? "mounted" : "not mounted",
        ...(image && this.opts.mountSocket && !img.dockerCli ? { "docker CLI": "missing in the runner image — gbt docker build" } : {}),
      },
    }
  }

  launch(req: LaunchRequest, baseEnv: NodeJS.ProcessEnv): Launch {
    const name = containerName(req.runId)
    const proxies = PROXY_VARS.filter((k) => !!baseEnv[k])
    const args = [
      "run", "--rm", "--init", "--name", name,
      // bubblewrap inside the container: new namespaces (SYS_ADMIN), its own
      // loopback for --unshare-net (NET_ADMIN), no seccomp filter.
      "--cap-add", "SYS_ADMIN", "--cap-add", "NET_ADMIN", "--security-opt", "seccomp=unconfined",
    ]
    // Through a proxy (corporate, or a Docker Sandbox) the proxy reaches the host;
    // otherwise map host.docker.internal to the host's gateway.
    if (!proxies.length) args.push("--add-host", "host.docker.internal:host-gateway")
    for (const k of proxies) args.push("-e", k)
    // Trust what this machine trusts (a proxy's CA, a corporate root).
    const ca = baseEnv.SSL_CERT_FILE ?? baseEnv.REQUESTS_CA_BUNDLE
    if (ca && existsSync(ca)) {
      args.push("-v", `${ca}:/etc/gbtui/ca.crt:ro`)
      for (const k of ["SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE"]) args.push("-e", `${k}=/etc/gbtui/ca.crt`)
    }
    if (platform() === "linux") args.push("--security-opt", "apparmor=unconfined")
    if (this.opts.memoryGb) args.push("--memory", `${this.opts.memoryGb}g`)
    if (this.opts.cpus) args.push("--cpus", String(this.opts.cpus))
    for (const p of [...new Set(req.paths)]) args.push("-v", `${p}:${p}`)
    if (this.opts.mountSocket) args.push("-v", "/var/run/docker.sock:/var/run/docker.sock")
    for (const [k, v] of Object.entries(req.env)) args.push("-e", `${k}=${v}`)
    // Secrets by name only: docker reads the value from this process's env.
    for (const k of req.secretNames) args.push("-e", k)
    // The host's time zone, so gbench's timestamped folders and logs match the host's.
    const tz = baseEnv.TZ ?? hostTimeZone()
    if (tz) args.push("-e", `TZ=${tz}`)
    args.push("-e", "PYTHONUNBUFFERED=1", "-e", "GBENCH_SANDBOX=required")
    args.push(this.opts.image, ...req.argv)
    return { file: "docker", args, env: { ...baseEnv }, handle: name }
  }

  mapEndpoint(url: string): string {
    return toHostGateway(url)
  }

  async cancel(launch: Launch): Promise<void> {
    if (launch.handle) await run("docker", ["rm", "-f", launch.handle], { timeoutMs: 20_000 })
  }
}

/** The host's IANA time zone from /etc/localtime (…/zoneinfo/Europe/Madrid), when it is a link. */
function hostTimeZone(): string | undefined {
  try {
    const m = readlinkSync("/etc/localtime").match(/zoneinfo\/(.+)$/)
    return m?.[1]
  } catch {
    return undefined
  }
}
