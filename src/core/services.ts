// Wires gbtui together once per process: config, the gbench client, the three
// runtimes (with cached probes) and the runner. The TUI and the CLI share it.

import { GbenchClient } from "../gbench/client.ts"
import { DockerRuntime } from "../runtime/docker.ts"
import { HostRuntime } from "../runtime/host.ts"
import { detectSandbox, type SandboxEnv } from "../runtime/sandbox-env.ts"
import { SbxRuntime } from "../runtime/sbx.ts"
import type { Runtime, RuntimeId, RuntimeStatus } from "../runtime/types.ts"
import { Config } from "./config.ts"
import { resolvePaths } from "./paths.ts"
import { Runner } from "./runner.ts"

export interface Services {
  config: Config
  gbench: GbenchClient
  runtimes: Record<RuntimeId, Runtime>
  sandbox: SandboxEnv
  probe(ids?: RuntimeId[], force?: boolean): Promise<Partial<Record<RuntimeId, RuntimeStatus>>>
  runner: Runner
  env: NodeJS.ProcessEnv
}

export function createServices(env: NodeJS.ProcessEnv = process.env): Services {
  const config = new Config(resolvePaths(env))
  const s = config.settings
  const gbench = new GbenchClient({ cacheDir: config.paths.cache, bin: s.gbenchBin ?? env.GBTUI_GBENCH })
  const runtimes: Record<RuntimeId, Runtime> = {
    host: new HostRuntime(),
    docker: new DockerRuntime({ image: s.docker.image, memoryGb: s.docker.memoryGb, cpus: s.docker.cpus, mountSocket: s.docker.mountSocket }),
    sbx: new SbxRuntime({ name: s.sbx.name, workspace: config.resultsDir, cpus: s.sbx.cpus, memoryGb: s.sbx.memoryGb }),
  }
  const cache = new Map<RuntimeId, { at: number; status: RuntimeStatus }>()
  const probe = async (ids: RuntimeId[] = ["host", "docker", "sbx"], force = false) => {
    const out: Partial<Record<RuntimeId, RuntimeStatus>> = {}
    await Promise.all(ids.map(async (id) => {
      const hit = cache.get(id)
      if (!force && hit && Date.now() - hit.at < 60_000) {
        out[id] = hit.status
        return
      }
      const status = await runtimes[id].probe()
      cache.set(id, { at: Date.now(), status })
      out[id] = status
    }))
    return out
  }
  const runner = new Runner({ config, gbench, runtimes, probe, env })
  return { config, gbench, runtimes, sandbox: detectSandbox(env), probe, runner, env }
}
