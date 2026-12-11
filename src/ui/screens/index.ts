// Every screen by name (static imports, so native builds can bound them).

import type { Screen } from "../state.ts"

export const screens: Record<string, () => Promise<Screen>> = {
  live: async () => (await import("./live.ts")).default(),
  jobs: async () => (await import("./jobs.ts")).default(),
  endpoints: async () => (await import("./endpoints.ts")).default(),
  results: async () => (await import("./results.ts")).default(),
  leaderboard: async () => (await import("./leaderboard.ts")).default(),
  suites: async () => (await import("./suites.ts")).default(),
  metrics: async () => (await import("./metrics.ts")).default(),
  hfmem: async () => (await import("./hfmem.ts")).default(),
  data: async () => (await import("./data.ts")).default(),
  system: async () => (await import("./system.ts")).default(),
  settings: async () => (await import("./settings.ts")).default(),
  run: async () => (await import("./run.ts")).default(),
}
