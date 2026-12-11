// gbench runs directly on this machine.

import { platform } from "node:os"
import { run } from "../core/proc.ts"
import type { Launch, LaunchRequest, Runtime, RuntimeStatus } from "./types.ts"

/** Linux kernel isolation gbench needs for code-executing suites. */
export async function probeBwrap(): Promise<{ ok: boolean; reason: string }> {
  if (platform() !== "linux") return { ok: false, reason: `${platform()} has no bubblewrap/prctl` }
  const r = await run("bwrap", ["--ro-bind", "/", "/", "--unshare-all", "--unshare-user", "true"], { timeoutMs: 10_000 })
  if (r.spawnError) return { ok: false, reason: "bubblewrap is not installed (apt install bubblewrap)" }
  if (r.code !== 0) return { ok: false, reason: `bubblewrap cannot create namespaces: ${(r.stderr || r.stdout).trim().split("\n")[0]}` }
  return { ok: true, reason: "bubblewrap works" }
}

export async function probeDockerDaemon(): Promise<{ ok: boolean; reason: string; version?: string }> {
  const r = await run("docker", ["info", "--format", "{{.ServerVersion}}"], { timeoutMs: 8000 })
  if (r.spawnError) return { ok: false, reason: "docker CLI not found" }
  if (r.code !== 0) return { ok: false, reason: (r.stderr || "docker daemon not running").trim().split("\n")[0] ?? "docker daemon not running" }
  return { ok: true, reason: `docker ${r.stdout.trim()}`, version: r.stdout.trim() }
}

export class HostRuntime implements Runtime {
  readonly id = "host" as const

  async probe(): Promise<RuntimeStatus> {
    const [bwrap, docker] = await Promise.all([probeBwrap(), probeDockerDaemon()])
    return {
      id: "host",
      available: true,
      reason: `${platform()} host`,
      canRun: { http: true, linux: bwrap.ok, docker: docker.ok, special: false },
      details: { bwrap: bwrap.reason, docker: docker.reason },
    }
  }

  launch(req: LaunchRequest, baseEnv: NodeJS.ProcessEnv): Launch {
    return { file: req.hostBin, args: req.argv, env: { ...baseEnv, ...req.env } }
  }

  mapEndpoint(url: string): string {
    return url
  }

  async cancel(): Promise<void> {}
}
