import { EventEmitter } from "node:events"
import { runApp } from "tui"
import { createServices } from "../../src/core/services.ts"
import { UiState } from "../../src/ui/state.ts"
import { homeScreen } from "../../src/ui/screens/home.ts"
import { keys, view } from "../../src/ui/app.ts"
class Out extends EventEmitter { columns = 160; rows = 48; isTTY = true; bytes = 0; writes = 0; write(d: string | Uint8Array) { this.bytes += typeof d === "string" ? Buffer.byteLength(d) : d.length; this.writes++; return true } }
class In extends EventEmitter { isTTY = true; setRawMode() { return this } resume() { return this } pause() { return this } setEncoding() { return this } ref() { return this } unref() { return this } }
const svc = createServices(process.env)
const ui = new UiState(svc); ui.stack = [homeScreen()]; await ui.loadGbench(); ui.poll()
const SCREEN = process.argv[2]
if (SCREEN) ui.stack.push((await (await import("../../src/ui/screens/index.ts")).screens[SCREEN]!()))
const out = new Out()
const app = runApp({ view: view(ui), keys: keys(ui), theme: ui.theme.tui, surfaces: false, output: out as any, input: new In() as any, colors: "truecolor" } as any)
ui.redraw = () => app.redraw()
await new Promise((r) => setTimeout(r, 500)); const b0 = out.bytes, w0 = out.writes
await new Promise((r) => setTimeout(r, 2000))
console.log(`${SCREEN ?? "home"}: ${((out.bytes - b0) / 2 / 1024).toFixed(0)} KiB/s, ${((out.writes - w0) / 2).toFixed(0)} writes/s`)
app.stop(); process.exit(0)
