export const RADAR_EFFORTS = ["persistent", "ultra", "max", "xhigh", "high", "medium", "low"];
export const numeric = (value) => typeof value === "number" && Number.isFinite(value);
const measurement = (value) => numeric(value) && value >= 0 ? value : null;
export const scored = (row) => numeric(row?.score150) && row.score150 >= 0;
export const keyOf = (row) => `${row.model}/${row.effort}`;
export const scoreText = (value) => measurement(value) !== null ? value.toFixed(2) : "—";
export const costText = (value) => measurement(value) !== null ? `$${value.toFixed(value > 0 && value < 0.1 ? 4 : 2)}` : "—";
export const minutes = (row) => measurement(row?.model_elapsed_seconds) !== null ? row.model_elapsed_seconds / 60 : null;
export const timeText = (row) => numeric(minutes(row)) ? `${minutes(row).toFixed(1)} 分钟` : "—";
export const modelName = (model) => model.replace(/^gpt-/i, "GPT-").replace(/-([a-z])/g, (_, letter) => ` ${letter.toUpperCase()}`);
export const modelParts = (model) => {
  const match = model.match(/^gpt-(\d+(?:\.\d+)*)(?:-(.*))?$/i);
  if (!match) return { generation: "", name: model };
  return {
    generation: `GPT-${match[1]}`,
    name: match?.[2]?.replace(/(^|-)([a-z])/g, (_, space, letter) => `${space ? " " : ""}${letter.toUpperCase()}`) || "GPT",
  };
};
export const dateText = (value) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
}).format(new Date(value)) : "未提供";

export function normalizeRadarSnapshot(data) {
  if (!Array.isArray(data?.rows)) throw new Error("官网 scores.rows 格式已变化");
  const keys = new Set();
  const rows = data.rows.map((row) => {
    if (typeof row?.model !== "string" || !row.model.trim() || row.model.trim().length > 128
      || typeof row.effort !== "string" || !row.effort.trim() || row.effort.trim().length > 64) {
      throw new Error("官网模型或档位标识无效");
    }
    const normalized = {
      model: row.model.trim().toLowerCase(), effort: row.effort.trim().toLowerCase(),
      score150: measurement(row.score150), cost_usd: measurement(row.cost_usd),
      model_elapsed_seconds: measurement(row.model_elapsed_seconds),
      cost_kind: typeof row.cost_kind === "string" ? row.cost_kind : "unknown",
    };
    const key = keyOf(normalized);
    if (keys.has(key)) throw new Error("官网返回重复的模型与档位");
    keys.add(key);
    return normalized;
  });
  const models = new Set(rows.map((row) => row.model));
  const unsupported = (Array.isArray(data.unsupported) ? data.unsupported : [])
    .filter((row) => typeof row?.model === "string" && models.has(row.model.trim().toLowerCase())
      && typeof row.effort === "string" && row.effort.trim())
    .map((row) => ({ model: row.model.trim().toLowerCase(), effort: row.effort.trim().toLowerCase() }));
  return {
    source: "https://codexradar.com/", fetched_at: data.fetched_at, score_max: 150, rows, unsupported,
    metadata: data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata) ? data.metadata : {},
    status: ["latest", "cached", "stale"].includes(data.status) ? data.status : "latest",
    ...(typeof data.error === "string" ? { error: data.error } : {}),
  };
}

export function modelsInOrder(rows) {
  const best = new Map();
  for (const row of rows) best.set(row.model, Math.max(best.get(row.model) ?? -1, scored(row) ? row.score150 : -1));
  const version = (model) => model.match(/^gpt-(\d+(?:\.\d+)*)/i)?.[1].split(".").map(Number) || [];
  return [...best.keys()].sort((a, b) => {
    const av = version(a), bv = version(b);
    for (let i = 0; i < Math.max(av.length, bv.length); i++) {
      const diff = (bv[i] ?? 0) - (av[i] ?? 0);
      if (diff) return diff;
    }
    return best.get(b) - best.get(a) || a.localeCompare(b);
  });
}

export function effortColumns(snapshot) {
  const all = new Set([...snapshot.rows, ...(snapshot.unsupported || [])].map((row) => row.effort));
  return [...RADAR_EFFORTS.filter(effort => all.has(effort)), ...[...all].filter((effort) => !RADAR_EFFORTS.includes(effort)).sort()];
}

export function matrixModels(rows, order = "best") {
  const models = modelsInOrder(rows);
  if (order === "version") return models;
  const scores = new Map();
  for (const row of rows) {
    if (scored(row) && (order === "best" || order === `effort:${row.effort}`)) {
      scores.set(row.model, Math.max(scores.get(row.model) ?? -1, row.score150));
    }
  }
  return models.sort((a, b) => (scores.get(b) ?? -1) - (scores.get(a) ?? -1));
}

const fixedFloors = [0, 60, 90, 110, 120, 130, 132, 134, 136, 138, 140, 142, 144, 146, 148];

export function scoreHeatmap(rows, mode = "fixed") {
  const scores = mode === "fixed" ? [] : rows.filter(scored).map(row => row.score150).sort((a, b) => a - b);
  const min = scores[0] ?? 0;
  const max = scores.at(-1) ?? 150;
  const lastColor = mode === "range" ? 4 : fixedFloors.length - 1;
  let floors = fixedFloors;
  if (mode === "range") {
    // Gemini uses five equal-width bands.
    floors = Array.from({ length: 5 }, (_, i) => min + (max - min) * (i / 5));
  } else if (scores.length) {
    // Quantile boundaries are observed scores. Keep equal scores in one band.
    const count = Math.min(scores.length, fixedFloors.length);
    floors = Array.from({ length: count }, (_, i) => scores[Math.floor(i * scores.length / count)]);
  }
  floors = [...new Set(floors)];
  const last = floors.length - 1;
  const color = i => last ? Math.round(i * lastColor / last) : Math.floor(lastColor / 2);
  const format = (digits) => new Intl.NumberFormat("zh-CN", { maximumFractionDigits: digits }).format;
  let label = format(2);
  if (scores.length && max > min) {
    const distinct = [...new Set([...floors, max])];
    for (let digits = 3; new Set(distinct.map(label)).size < distinct.length; digits++) {
      if (digits > 12) { label = String; break; }
      label = format(digits);
    }
  }
  return {
    min: label(min), max: label(max),
    level: score => measurement(score) === null ? undefined
      : color(Math.max(0, floors.findLastIndex(floor => score >= floor))),
    bands: floors.map((floor, i) => ({
      level: color(i),
      floor,
      label: i < last ? `${label(floor)} – < ${label(floors[i + 1])} 分`
        : !scores.length ? `≥ ${label(floor)} 分`
        : floor === max ? `${label(max)} 分` : `${label(floor)} – ${label(max)} 分`,
    })),
  };
}

export function rankRows(rows, type = "score", { onlyAbove90 = false, limit = 5 } = {}) {
  const eligible = rows.filter((row) => scored(row) && (!onlyAbove90 || row.score150 > 90))
    .filter((row) => type === "value" ? numeric(row.cost_usd) && row.cost_usd > 0
      : type === "speed" ? numeric(minutes(row)) && minutes(row) > 0 : true);
  const metric = (row) => type === "value" ? row.score150 / row.cost_usd : type === "speed" ? row.score150 / minutes(row) : row.score150;
  const effortIndex = (row) => RADAR_EFFORTS.includes(row.effort) ? RADAR_EFFORTS.indexOf(row.effort) : RADAR_EFFORTS.length;
  return eligible.sort((a, b) => metric(b) - metric(a) || b.score150 - a.score150 || a.model.localeCompare(b.model)
    || effortIndex(a) - effortIndex(b) || a.effort.localeCompare(b.effort)).slice(0, limit);
}

export function resolveRadarSelection(snapshot, selected, rankingRows = null) {
  const unsupported = new Set(snapshot?.unsupported?.map(keyOf));
  const candidates = rankingRows || (snapshot?.rows || []).filter((item) => !unsupported.has(keyOf(item)));
  const current = selected && candidates.find((item) => keyOf(item) === keyOf(selected));
  if (current) return current;
  if (!rankingRows && selected && snapshot?.rows.some((item) => item.model === selected.model)
    && effortColumns(snapshot).includes(selected.effort) && !unsupported.has(keyOf(selected))) {
    return { model: selected.model, effort: selected.effort };
  }
  return rankRows(candidates)[0] || null;
}

// A loader belongs to one hook lifetime. Transport coalesces reads across lifetimes.
export function createRadarLoader(readSnapshot, initialSnapshot = null) {
  let generation = 0;
  let lastSnapshot = initialSnapshot;
  return {
    async load(force, publish) {
      const request = ++generation;
      publish({ snapshot: lastSnapshot, loading: true, error: null });
      try {
        const snapshot = normalizeRadarSnapshot(await readSnapshot(force));
        if (request !== generation) return;
        lastSnapshot = snapshot;
        publish({ snapshot, loading: false, error: snapshot.status === "stale" ? snapshot.error || "官网读取失败" : null });
      } catch (failure) {
        if (request !== generation) return;
        const error = failure?.message || String(failure);
        lastSnapshot = lastSnapshot ? { ...lastSnapshot, status: "stale", error } : null;
        publish({ snapshot: lastSnapshot, loading: false, error });
      }
    },
    cancel() { generation += 1; },
  };
}
