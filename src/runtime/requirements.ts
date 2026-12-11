// HINT table: what a suite needs from the machine. It only steers the choice of
// runtime; `gbench --preflight` inside the chosen runtime is the truth. The CI
// canary updates this table when gbench adds or changes suites.

import type { SuiteClass } from "./types.ts"

/** Need Linux kernel isolation: bubblewrap + prctl (GBENCH_SANDBOX=required). */
const LINUX = new Set(["cruxeval", "lcb", "livecodebench", "codeforces", "scicode", "nestful", "acebench"])

/** Need a Docker daemon and locally built gbench-* images (several docker-out-of-docker). */
const DOCKER = new Set([
  "swe_bench_live", "swe_bench_multilingual", "swe_bench_pro", "multi_swe_bench", "copilot_bench_swe",
  "terminal_bench", "bfcl", "bfcl_v4_agentic", "multipl_e", "bigcodebench", "aider_polyglot", "ojbench",
  "putnam_formal", "tau2", "tau3", "toolbench", "mcp_bench", "mcp_atlas", "skillsbench", "wildclawbench",
  "cyberseceval", "api_bank", "hmmt", "aime", "livebench", "omnidocbench", "spider2", "gaia2",
])

/** Need more than Docker: /dev/kvm (osworld) or host iptables (swe_lancer). */
const SPECIAL = new Set(["ui_control_osworld", "swe_lancer"])

export function classOf(suite: string): SuiteClass {
  if (SPECIAL.has(suite)) return "special"
  if (DOCKER.has(suite)) return "docker"
  if (LINUX.has(suite)) return "linux"
  return "http"
}

/** Golden Set task that executes model code (needs the Linux sandbox). */
export const GOLDEN_LINUX_TASKS = new Set(["code_canonical"])

export interface Needs {
  linux: boolean
  docker: boolean
  special: string[]
}

export function needsOf(suites: readonly string[], opts: { golden?: boolean; goldenTasks?: readonly string[]; quality?: boolean } = {}): Needs {
  const classes = suites.map(classOf)
  const goldenLinux = opts.golden === true && (!opts.goldenTasks?.length || opts.goldenTasks.some((t) => GOLDEN_LINUX_TASKS.has(t)))
  return {
    linux: classes.includes("linux") || goldenLinux,
    docker: classes.includes("docker") || opts.quality === true,
    special: suites.filter((s) => classOf(s) === "special"),
  }
}
