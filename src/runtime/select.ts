// Chooses where a run executes. `auto` follows the suites' needs:
//   only HTTP suites            → host
//   Linux-class (bwrap/prctl)   → host if bubblewrap works, else sbx, else docker
//   Docker-class                → host if Docker works, else sbx, else docker with the socket
// The choice and its reason are recorded with the run; gbench --preflight in
// the chosen runtime is still the final word.

import type { Needs } from "./requirements.ts"
import type { RuntimeId, RuntimeStatus } from "./types.ts"

export type RuntimePreference = "auto" | RuntimeId

export interface Selection {
  runtime: RuntimeId
  reason: string
  /** Problems the user should see before launching (never silent). */
  warnings: string[]
}

export function selectRuntime(pref: RuntimePreference, needs: Needs, status: Partial<Record<RuntimeId, RuntimeStatus>>): Selection {
  const warnings: string[] = []
  const ok = (id: RuntimeId, cls: "http" | "linux" | "docker") => {
    const s = status[id]
    return !!s && s.available && s.canRun[cls]
  }
  const fits = (id: RuntimeId) => ok(id, "http") && (!needs.linux || ok(id, "linux")) && (!needs.docker || ok(id, "docker"))
  if (needs.special.length) {
    warnings.push(`${needs.special.join(", ")} need host prerequisites gbtui cannot provide (/dev/kvm or host iptables); gbench --preflight will say what is missing`)
  }

  if (pref !== "auto") {
    if (!fits(pref)) warnings.push(explainMissing(pref, needs, status[pref]))
    return { runtime: pref, reason: `forced --runtime ${pref}`, warnings }
  }
  if (!needs.linux && !needs.docker) return { runtime: "host", reason: "HTTP-only suites run on the host", warnings }
  for (const id of ["host", "sbx", "docker"] as const) {
    if (fits(id)) {
      const what = [needs.linux && "Linux sandbox (bubblewrap)", needs.docker && "Docker"].filter(Boolean).join(" + ")
      return { runtime: id, reason: `${what} available in ${id}`, warnings }
    }
  }
  // Nothing fits: run on the host and let gbench report infra_required per suite.
  warnings.push(explainMissing("host", needs, status.host))
  if (!status.sbx?.available) warnings.push("install Docker Sandboxes (sbx) to run code-executing and grader suites in an isolated microVM")
  else if (!status.docker?.available) warnings.push("or build the docker runtime's runner image: gbt docker build")
  return { runtime: "host", reason: "no runtime satisfies every suite; gbench will mark the rest infra_required", warnings }
}

function explainMissing(id: RuntimeId, needs: Needs, s: RuntimeStatus | undefined): string {
  if (!s?.available) return `${id} is not available: ${s?.reason ?? "not probed"}`
  const lacks = [needs.linux && !s.canRun.linux && "the Linux sandbox (bubblewrap)", needs.docker && !s.canRun.docker && "Docker"].filter(Boolean)
  return lacks.length ? `${id} lacks ${lacks.join(" and ")}` : `${id} is ready`
}
