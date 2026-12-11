// gbt install-skill — copy the agent skill where agents look for skills.

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { SKILL_MD } from "../../assets.ts"
import { register } from "../registry.ts"

const TARGETS: Record<string, string> = {
  claude: join(homedir(), ".claude", "skills"),
  agents: join(homedir(), ".agents", "skills"),
  codex: join(homedir(), ".codex", "skills"),
}

register({
  name: "install-skill",
  summary: "Install the gbtui skill for coding agents (Claude Code, Codex, .agents)",
  opts: [
    { name: "target", type: "list", description: `Where: ${Object.keys(TARGETS).join(", ")} (default: claude,agents)` },
    { name: "dir", type: "string", description: "A custom skills directory instead" },
  ],
  async run(ctx) {
    const dirs = ctx.args.dir ? [ctx.args.dir as string] : ((ctx.args.target as string[] | undefined) ?? ["claude", "agents"]).map((t) => TARGETS[t]).filter((d): d is string => !!d)
    const installed: string[] = []
    for (const d of dirs) {
      mkdirSync(d, { recursive: true })
      const dest = join(d, "gbtui")
      mkdirSync(dest, { recursive: true })
      writeFileSync(join(dest, "SKILL.md"), SKILL_MD)
      if (existsSync(join(dest, "SKILL.md"))) installed.push(dest)
    }
    return { data: { installed }, text: installed.map((p) => `✓ ${p}`).join("\n") }
  },
})
