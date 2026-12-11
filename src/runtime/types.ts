// A runtime decides WHERE gbench runs: on the host, in an ephemeral Docker
// container, or inside a Docker Sandboxes (sbx) microVM. The runner only ever
// sees a command line; every runtime-specific detail lives behind this type.

export type RuntimeId = "host" | "docker" | "sbx"

/** Suite requirement classes (see requirements.ts). */
export type SuiteClass = "http" | "linux" | "docker" | "special"

export interface RuntimeStatus {
  id: RuntimeId
  available: boolean
  /** Why it is (un)available, one line. */
  reason: string
  /** Which suite classes this runtime can run on this machine. */
  canRun: Record<SuiteClass, boolean>
  details: Record<string, string>
}

export interface LaunchRequest {
  runId: string
  /** gbench arguments (endpoint URLs already mapped with mapEndpoint). */
  argv: string[]
  /** gbench executable on the host (host runtime only). */
  hostBin: string
  /** Non-secret variables to set, with values. */
  env: Record<string, string>
  /** Secret variable NAMES to forward; values never appear in argv. */
  secretNames: string[]
  /** Paths gbench must see at the same location (results dir, HF cache, tokenizer). */
  paths: string[]
}

export interface Launch {
  file: string
  args: string[]
  /** Environment for the spawned process (host env plus what the runtime needs). */
  env: NodeJS.ProcessEnv
  /** Name of a container/sandbox exec to clean up on cancel, if any. */
  handle?: string
}

export interface Runtime {
  readonly id: RuntimeId
  probe(): Promise<RuntimeStatus>
  /** Pure: builds the command line that runs gbench in this runtime. */
  launch(req: LaunchRequest, baseEnv: NodeJS.ProcessEnv): Launch
  /** Endpoint URL as seen from inside the runtime. */
  mapEndpoint(url: string): string
  /** Optional: get ready for a run against these endpoint URLs (host view), e.g. allow them in a network policy. */
  prepare?(ctx: { endpointUrls: string[]; log: (line: string) => void }): Promise<void>
  /** Extra cleanup after the process group was signalled (e.g. docker rm -f). */
  cancel(launch: Launch): Promise<void>
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"])

/** Rewrites loopback URLs so a container or microVM reaches the host's server. */
export function toHostGateway(url: string, gateway = "host.docker.internal"): string {
  try {
    const u = new URL(url)
    if (!LOOPBACK.has(u.hostname)) return url
    u.hostname = gateway
    return u.toString().replace(/\/$/, url.endsWith("/") ? "/" : "")
  } catch {
    return url
  }
}
