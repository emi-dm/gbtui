// gbt docker build|check · gbt sbx init|status — prepare the runtimes.

import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { COMPAT, DOCKERFILE } from "../../assets.ts"
import { run as runProc } from "../../core/proc.ts"
import type { DockerRuntime } from "../../runtime/docker.ts"
import type { SbxRuntime } from "../../runtime/sbx.ts"
import { CliError } from "../envelope.ts"
import { register, type Ctx } from "../registry.ts"

const compat = COMPAT

/** Runs a command with its output streamed to stderr (stdout stays clean for --json). */
function stream(cmd: string[], ctx: Ctx): Promise<number> {
  if (!ctx.json) process.stderr.write(`$ ${cmd.join(" ")}\n`)
  return new Promise((resolve) => {
    const child = spawn(cmd[0] as string, cmd.slice(1), { stdio: ["ignore", "pipe", "pipe"] })
    child.stdout?.on("data", (d: Buffer) => process.stderr.write(d))
    child.stderr?.on("data", (d: Buffer) => process.stderr.write(d))
    child.on("close", (code) => resolve(code ?? 1))
    child.on("error", () => resolve(127))
  })
}

register(
  {
    name: "docker build",
    summary: "Build gbtui's Linux image for gbench (bubblewrap + docker CLI)",
    opts: [{ name: "gbench", type: "string", description: "pip spec for gbench (default: gbench-compat.json)" }],
    async run(ctx) {
      const d = ctx.svc.runtimes.docker as DockerRuntime
      // The Dockerfile travels inside gbtui (also in native builds): write it to the cache.
      const dir = join(ctx.svc.config.paths.cache, "docker")
      mkdirSync(dir, { recursive: true })
      const file = join(dir, "Dockerfile.gbench")
      writeFileSync(file, DOCKERFILE)
      const cmd = ["docker", "build", "-f", file, "-t", d.opts.image, "--build-arg", `GBENCH_SPEC=${(ctx.args.gbench as string | undefined) ?? compat.install.spec}`, dirname(file)]
      const code = await stream(cmd, ctx)
      if (code !== 0) throw new CliError("runtime_unavailable", `docker build failed (exit ${code})`)
      return { data: { image: d.opts.image, built: true }, text: `built ${d.opts.image}` }
    },
  },
  {
    name: "docker check",
    summary: "Check the image: gbench runs and bubblewrap can create namespaces",
    opts: [],
    async run(ctx) {
      const d = ctx.svc.runtimes.docker as DockerRuntime
      const base = ["run", "--rm", "--cap-add", "SYS_ADMIN", "--cap-add", "NET_ADMIN", "--security-opt", "seccomp=unconfined", "--security-opt", "apparmor=unconfined", "--entrypoint", "sh", d.opts.image, "-c"]
      const g = await runProc("docker", [...base, "gbench --version"], { timeoutMs: 120_000 })
      // The same isolation gbench asks bubblewrap for when it runs model code.
      const probe = "bwrap --ro-bind / / --tmpfs /run --dev /dev --unshare-pid --proc /proc --unshare-ipc --unshare-uts --cap-drop ALL --tmpfs /tmp --die-with-parent --new-session --unshare-net python3 -c 'print(1)'"
      const b = await runProc("docker", [...base, probe], { timeoutMs: 120_000 })
      const data = { image: d.opts.image, gbench: g.code === 0 ? g.stdout.trim() : undefined, bwrap: b.code === 0 && b.stdout.trim() === "1", error: g.code !== 0 ? (g.stderr || g.stdout).trim().split("\n").pop() : b.code !== 0 ? (b.stderr || b.stdout).trim().split("\n").pop() : undefined }
      return { data, text: `gbench: ${data.gbench ?? `✗ ${data.error ?? ""}`}\nbubblewrap: ${data.bwrap ? "✓" : "✗"}`, exitCode: data.gbench && data.bwrap ? 0 : 1 }
    },
  },
  {
    name: "sbx init",
    summary: "Create the gbtui-runner Docker Sandbox, allow its network (scoped to it) and install gbench — one step",
    opts: [
      { name: "dry-run", type: "boolean", description: "Only print the commands" },
      { name: "yes", alias: "y", type: "boolean", description: "(kept for compatibility; init runs without asking)" },
      { name: "reinstall", type: "boolean", description: "Reinstall gbench even if the sandbox has it" },
      { name: "endpoint-url", type: "string", description: "Also allow this endpoint (saved endpoints are always allowed)" },
    ],
    async run(ctx) {
      const sbx = ctx.svc.runtimes.sbx as SbxRuntime
      const s = ctx.svc.config.settings
      const urls = [...s.endpoints.map((e) => e.baseUrl), `http://127.0.0.1:${s.adapter?.port ?? 11439}/v1`, ...(ctx.args.endpointUrl ? [ctx.args.endpointUrl as string] : [])]
      const steps = [sbx.createCommand(), sbx.allowNetworkCommand(urls, true), sbx.installCommand(compat.install.spec)]
      if (ctx.args.dryRun) {
        return {
          data: { commands: steps.map((x) => x.join(" ")), ran: false },
          text: [...steps.map((x) => `$ ${x.join(" ")}`), "", "The network rule is scoped to this sandbox only. Run without --dry-run to execute."].join("\n"),
        }
      }
      const onLine = (l: string) => {
        if (!ctx.json) process.stderr.write(`${l}\n`)
      }
      try {
        const r = await sbx.setup({ spec: compat.install.spec, endpointUrls: urls, reinstall: ctx.args.reinstall as boolean | undefined, onLine })
        await ctx.svc.probe(["sbx"], true)
        return { data: { ran: true, ...r }, text: `sandbox ${sbx.opts.name} ready${r.created ? " (created)" : ""}${r.installed ? " · gbench installed" : ""} · network: ${r.network.join(", ")}` }
      } catch (e) {
        throw new CliError("runtime_unavailable", (e as Error).message)
      }
    },
  },
)
