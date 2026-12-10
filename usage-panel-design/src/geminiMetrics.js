// The upstream score file and per-task telemetry are published independently.
export async function enrichGemini(data, scoreText, readText) {
  try {
    const script = await readText('/assets/model-iq.js');
    const path = /\bMETRICS_URL\s*=\s*['"](\/assets\/model-iq-metrics-[0-9a-f]{8,64}\.json)['"]/.exec(script)?.[1];
    if (!path) return data;
    const metrics = JSON.parse(await readText(path));
    if (metrics.schema !== 'gemini-iq-metrics/1' || metrics.round_id !== data.round.id) return data;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scoreText));
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (metrics.score_source_sha256 !== hash) return data;
    const tasks = JSON.parse(scoreText).tasks.map(task => task.id);
    const items = new Map(metrics.items.map(item => [`${item.variant_id}:${item.task_id}`, item]));
    function total(id, field) {
      const values = tasks.map(task => items.get(`${id}:${task}`)?.[field]);
      if (!values.length || values.some(value => !Number.isFinite(value) || value < 0 || (field === 'duration_seconds' && value === 0))) return null;
      return values.reduce((a,b) => a+b, 0);
    }
    return {...data, models: data.models.map(model => ({...model, variants: model.variants.map(v => ({...v, usd:total(v.id,'api_equivalent_usd'), seconds:total(v.id,'duration_seconds')}))}))};
  } catch { return data; }
}
