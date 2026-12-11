import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { DockerRuntime } from "../../src/runtime/docker.ts"
import { HostRuntime } from "../../src/runtime/host.ts"
import { classOf, needsOf } from "../../src/runtime/requirements.ts"
import { detectSandbox, forbiddenHostsInLog, parseProxyBlock } from "../../src/runtime/sandbox-env.ts"
import { SbxRuntime } from "../../src/runtime/sbx.ts"
import { selectRuntime } from "../../src/runtime/select.ts"
import { toHostGateway, type LaunchRequest, type RuntimeStatus } from "../../src/runtime/types.ts"

const req: LaunchRequest = {
  runId: "20261210-1742-lfm3",
  argv: ["--remote-endpoint", "http://host.docker.internal:11434/v1", "--evals", "cruxeval"],
  hostBin: "/home/u/.local/bin/gbench",
  env: { GBENCH_SCICODE_EVAL_TIMEOUT_S: "120" },
  secretNames: ["OPENAI_API_KEY"],
  paths: ["/data/results", "/home/u/.cache/huggingface"],
}

test("loopback URLs are rewritten to the host gateway, others untouched", () => {
  assert.equal(toHostGateway("http://localhost:11434/v1"), "http://host.docker.internal:11434/v1")
  assert.equal(toHostGateway("http://127.0.0.1:8080"), "http://host.docker.internal:8080")
  assert.equal(toHostGateway("https://api.example.com/v1"), "https://api.example.com/v1")
  assert.equal(toHostGateway("not a url"), "not a url")
})

test("docker launch: identity mounts, secrets by name, socket opt-in", () => {
  const plain = new DockerRuntime({ image: "gbtui/gbench:0.6.0" }).launch(req, { OPENAI_API_KEY: "sk-secret-value" })
  assert.ok(plain.args.includes("NET_ADMIN"), "bubblewrap needs its own loopback")
  assert.ok(plain.args.join(" ").includes("host.docker.internal:host-gateway"), "no proxy: map the host gateway")
  const proxied = new DockerRuntime({ image: "i" }).launch(req, { HTTPS_PROXY: "http://proxy:3128" }).args.join(" ")
  assert.ok(proxied.includes("-e HTTPS_PROXY") && !proxied.includes("host-gateway"), "behind a proxy: forward it instead")
  const a = plain.args.join(" ")
  assert.ok(a.includes("-v /data/results:/data/results"))
  assert.ok(a.includes("-e OPENAI_API_KEY "), "secret forwarded by name")
  assert.ok(!a.includes("sk-secret-value"), "secret value never in argv")
  assert.ok(!a.includes("docker.sock"))
  assert.ok(a.endsWith("gbtui/gbench:0.6.0 --remote-endpoint http://host.docker.internal:11434/v1 --evals cruxeval"))
  assert.equal(plain.handle, "gbtui-20261210-1742-lfm3")
  const sock = new DockerRuntime({ image: "i", mountSocket: true }).launch(req, {})
  assert.ok(sock.args.join(" ").includes("/var/run/docker.sock:/var/run/docker.sock"))
})

test("sbx launch: exec in the workspace, secrets by name, gbench argv intact", () => {
  const sbx = new SbxRuntime({ name: "gbtui-runner", workspace: "/data/results" })
  const l = sbx.launch(req, { OPENAI_API_KEY: "sk-secret-value" })
  assert.equal(l.file, "sbx")
  assert.deepEqual(l.args.slice(0, 4), ["--no-input", "exec", "-w", "/data/results"])
  assert.ok(l.args.includes("OPENAI_API_KEY"))
  assert.ok(!l.args.join(" ").includes("sk-secret-value"))
  assert.deepEqual(l.args.slice(-(req.argv.length + 1)), ["gbench", ...req.argv])
  assert.equal(l.handle, "/data/results/.gbtui-20261210-1742-lfm3.pid")
  assert.deepEqual(sbx.allowNetworkCommand("http://localhost:11434/v1").slice(-1)[0]?.split(",").sort(), ["**.hf.co", "**.huggingface.co", "huggingface.co", "localhost:11434"])
})

test("suite classes and needs", () => {
  assert.equal(classOf("gsm8k"), "http")
  assert.equal(classOf("cruxeval"), "linux")
  assert.equal(classOf("swe_bench_live"), "docker")
  assert.equal(classOf("swe_lancer"), "special")
  assert.deepEqual(needsOf(["gsm8k", "cruxeval"]), { linux: true, docker: false, special: [] })
  assert.equal(needsOf([], { golden: true }).linux, true, "golden code_canonical executes code")
  assert.equal(needsOf([], { golden: true, goldenTasks: ["math_canonical"] }).linux, false)
})

const st = (id: "host" | "docker" | "sbx", available: boolean, linux: boolean, docker: boolean): RuntimeStatus =>
  ({ id, available, reason: "", canRun: { http: available, linux, docker, special: false }, details: {} })

test("auto selection follows the suites' needs", () => {
  const macHost = st("host", true, false, true)
  const sbx = st("sbx", true, true, true)
  const dock = st("docker", true, true, false)
  assert.equal(selectRuntime("auto", needsOf(["gsm8k"]), { host: macHost }).runtime, "host")
  assert.equal(selectRuntime("auto", needsOf(["cruxeval"]), { host: macHost, sbx, docker: dock }).runtime, "sbx")
  assert.equal(selectRuntime("auto", needsOf(["cruxeval"]), { host: macHost, docker: dock }).runtime, "docker")
  const linuxHost = st("host", true, true, true)
  assert.equal(selectRuntime("auto", needsOf(["cruxeval", "bfcl"]), { host: linuxHost }).runtime, "host")
  const macNoDocker = st("host", true, false, false)
  const none = selectRuntime("auto", needsOf(["bfcl"]), { host: macNoDocker, docker: dock })
  assert.equal(none.runtime, "host")
  assert.ok(none.warnings.length > 0)
  const forced = selectRuntime("docker", needsOf(["bfcl"]), { docker: dock })
  assert.equal(forced.runtime, "docker")
  assert.match(forced.warnings[0] ?? "", /lacks Docker/)
})

test("sandbox detection and proxy 403 hints", () => {
  assert.deepEqual(detectSandbox({ SANDBOX_NAME: "x" }, () => false), { inside: true, name: "x" })
  assert.deepEqual(detectSandbox({}, () => false), { inside: false })
  assert.equal(parseProxyBlock("Approval required for cas-server.xethub.hf.co:443.\n")?.kind, "approval")
  const deny = parseProxyBlock("Blocked by network policy: domain foo.com\n  rule: x", "sb1")
  assert.deepEqual(deny?.commands, ["sbx policy allow network --sandbox sb1 foo.com"])
  assert.equal(parseProxyBlock("Blocked by org policy")?.kind, "org-policy")
  const log = readFileSync(new URL("../fixtures/gbench-0.6.0/runs/gsm8k-error.log", import.meta.url), "utf8")
  assert.deepEqual(forbiddenHostsInLog(log), ["cas-server.xethub.hf.co"])
})

test("host probe runs on this machine", async () => {
  const s = await new HostRuntime().probe()
  assert.equal(s.available, true)
  assert.equal(typeof s.canRun.linux, "boolean")
})

test("runtime states say what is missing and how to fix it (real macOS reasons)", async () => {
  const { runtimeState } = await import("../../src/ui/widgets/runtime-state.ts")
  const none = { http: false, linux: false, docker: false, special: false }
  const off = (id: "docker" | "sbx", reason: string) => runtimeState(id, { id, available: false, reason, canRun: none, details: {} })
  assert.deepEqual(off("sbx", "sandbox gbtui-runner does not exist (gbt sbx init)"), { text: "no sandbox yet: gbt sbx init", tone: "setup" })
  assert.equal(off("sbx", "sbx (Docker Sandboxes) is not installed").tone, "off")
  assert.equal(off("docker", "Cannot connect to the Docker daemon at unix:///Users/emi/.docker/run/docker.sock. Is the docker daemon running?").text, "Docker Desktop is off")
  assert.equal(runtimeState("sbx", undefined).tone, "probing")
})
