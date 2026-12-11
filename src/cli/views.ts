// snake_case views of internal objects: the agent contract never leaks
// gbtui's internal (camelCase) config format.

import type { Endpoint } from "../core/config.ts"
import type { RunSummary, Score } from "../core/runs.ts"

export function endpointView(e: Endpoint, active?: string) {
  return {
    name: e.name,
    base_url: e.baseUrl,
    model: e.model,
    served_model_id: e.servedModelId,
    tokenizer: e.tokenizer,
    tokenizer_source: e.tokenizerSource,
    tokenizer_confidence: e.tokenizerConfidence,
    tokenizer_trust_remote_code: e.tokenizerTrustRemoteCode ?? false,
    provider: e.provider,
    quant: e.quant,
    capabilities: e.capabilities ?? [],
    context_length: e.contextLength,
    parameter_count: e.parameterCount,
    api_key_env: e.apiKeyEnv,
    active: active === undefined ? undefined : e.name === active,
  }
}

export function scoreView(s: Score) {
  return {
    kind: s.kind,
    name: s.name,
    value: s.value,
    unit: s.unit,
    status: s.status,
    leaderboard_comparable: s.comparable,
    leaderboard_comparable_reason: s.comparableReasons,
    scaffold_id: s.scaffoldId,
    subject_id: s.subjectId,
    n: s.n,
    correct: s.correct,
    pillar: s.pillar,
  }
}

export function runView(r: RunSummary, withScores = true) {
  return {
    run_id: r.id,
    started: r.started,
    status: r.status,
    kind: r.kind,
    model: r.model,
    endpoint: r.endpoint,
    quant: r.quant,
    runtime: r.runtime,
    scaffold_ids: r.scaffoldIds,
    subject_ids: r.subjectIds,
    mean_pct_gbtui: r.meanPct,
    valid: r.valid,
    archived: r.archived,
    notes: r.notes,
    tags: r.tags,
    run_dir: r.dir,
    result_dir: r.gbenchDir,
    ...(withScores ? { scores: r.scores.map(scoreView) } : {}),
  }
}
