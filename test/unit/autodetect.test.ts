import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { autodetectEndpoint, normalizeBaseUrl } from "../../src/core/endpoints/autodetect.ts"
import { fingerprintFromHfConfig, matchFingerprint } from "../../src/core/endpoints/fingerprint.ts"
import { replayTransport, type HttpResponse } from "../../src/core/endpoints/http.ts"
import { nameAffinity, parseOllamaTag, repoFromServedId } from "../../src/core/endpoints/tokenizer-resolve.ts"

const recorded = (name: string) =>
  replayTransport(JSON.parse(readFileSync(new URL(`../fixtures/endpoints/recorded-${name}.json`, import.meta.url), "utf8")) as Record<string, HttpResponse>)
const base = "http://host.docker.internal:11434"

test("lfm3 on Ollama: only URL + id → tokenizer, quant, capabilities", async () => {
  const r = await autodetectEndpoint({ baseUrl: base, model: "lfm3:1.7b-nvfp4", name: "lfm3" }, { http: recorded("lfm3") })
  assert.deepEqual(r.problems, [])
  assert.equal(r.provider, "ollama")
  assert.equal(r.endpoint.baseUrl, "http://host.docker.internal:11434/v1")
  assert.equal(r.endpoint.tokenizer, "LiquidAI/LFM3-1.7B", r.tokenizer.trace.join("\n"))
  assert.equal(r.endpoint.quant, "nvfp4")
  assert.ok(r.endpoint.capabilities?.includes("thinking"))
  assert.equal(r.endpoint.contextLength, 262144)
  // Fine-tunes share the fingerprint; the family root and -Base were candidates too.
  assert.ok(r.tokenizer.alternatives.some((a) => a.repo === "LiquidAI/LFM3-1.7B-Base" && a.verified))
})

test("a GGUF pulled from hf.co climbs base_model to the original repo", async () => {
  const r = await autodetectEndpoint({ baseUrl: base, model: "hf.co/openbmb/MiniCPM5-15B-A2.5B-GGUF:Q8_0", name: "m" }, { http: recorded("minicpm") })
  assert.equal(r.endpoint.tokenizer, "openbmb/MiniCPM5-15B-A2.5B", r.tokenizer.trace.join("\n"))
  assert.equal(r.endpoint.quant, "Q8_0")
})

test("sparse metadata still resolves; remote-code tokenizers are flagged, not enabled", async () => {
  const r = await autodetectEndpoint({ baseUrl: base, model: "qwen4:35b-a3b-nvfp4", name: "q" }, { http: recorded("qwen4") })
  assert.equal(r.endpoint.tokenizer, "Qwen/Qwen4-35B-A3B", r.tokenizer.trace.join("\n"))
  assert.equal(r.tokenizer.remoteCode, true)
  assert.equal(r.endpoint.tokenizerTrustRemoteCode, undefined)
  assert.ok(r.problems.some((p) => p.includes("--tokenizer-trust-remote-code")))
})

test("an id the endpoint does not serve is reported", async () => {
  const r = await autodetectEndpoint({ baseUrl: base, model: "nope:1b", name: "n", tokenizer: "x/y" }, { http: recorded("lfm3") })
  assert.ok(r.problems.some((p) => p.includes("is not served")))
  assert.equal(r.endpoint.tokenizerConfidence, "manual")
})

test("helpers", () => {
  assert.equal(normalizeBaseUrl("localhost:11434/"), "http://localhost:11434/v1")
  assert.equal(normalizeBaseUrl("https://api.x.com/v1"), "https://api.x.com/v1")
  assert.equal(repoFromServedId("hf.co/org/X-GGUF:Q8_0"), "org/X-GGUF")
  assert.equal(repoFromServedId("lfm3:1.7b"), undefined)
  assert.deepEqual(parseOllamaTag("qwen4:35b-a3b-nvfp4"), { family: "qwen4", size: "35b-a3b" })
  assert.deepEqual(parseOllamaTag("lfm3:1.7b-nvfp4"), { family: "lfm3", size: "1.7B" })
  assert.ok(nameAffinity("qwen4:35b-a3b-nvfp4", "Qwen/Qwen4-35B-A3B") > nameAffinity("qwen4:35b-a3b-nvfp4", "Qwen/Qwen3.6-35B-A3B"))
})

test("fingerprints: a hard mismatch rejects, architecture/context only add evidence", () => {
  const [hf] = fingerprintFromHfConfig({ model_type: "lfm3", vocab_size: 128000, num_hidden_layers: 24, hidden_size: 2048, num_attention_heads: 16, num_key_value_heads: 4, max_position_embeddings: 262144 })
  assert.ok(hf)
  assert.equal(matchFingerprint({ architecture: "lfm3", layers: 24, hidden: 2048, vocabSize: 128000 }, hf).ok, true)
  assert.equal(matchFingerprint({ layers: 28, hidden: 2048, vocabSize: 128000 }, hf).ok, false)
  assert.equal(matchFingerprint({ architecture: "other", layers: 24, hidden: 2048 }, hf).ok, false, "two fields are not enough evidence")
})

test("Docker Model Runner: GGUF metadata from its native API (string values, per-layer lists)", async () => {
  const r = await autodetectEndpoint({ baseUrl: "http://localhost:12434/engines/v1", model: "docker.io/ai/lfm3:q4", name: "dmr" }, { http: recorded("dmr") })
  assert.equal(r.provider, "docker-model")
  assert.equal(r.endpoint.quant, "Q4_K_M")
  assert.equal(r.endpoint.contextLength, 16384)
  // The GGUF names LFM3-1.7B-Base as its base; a chat endpoint still gets the instruct tokenizer.
  assert.equal(r.endpoint.tokenizer, "LiquidAI/LFM3-1.7B", r.tokenizer.trace.join("\n"))
})
