import {normalizeModelStats, metricValue as numberValue} from "./modelUsage.js";
import {dateKeyInTimezone} from "./usagePeriod.js";

export const formatRelativeTime = (ms, nowMs = Date.now()) => {
  if (!ms) return "未提供";
  const diff = nowMs - ms;
  if (diff < 0) return "未来时间";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
};

export const quotaRemainingPercent = (usage) => {
  if (usage?.mode === "unrestricted" || usage?.quota?.remaining == null || (usage?.status && usage.status !== "active")) return null;
  const limit = Number(usage?.quota?.limit);
  const remaining = Number(usage?.quota?.remaining);
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(remaining)) return null;
  return Number(Math.min(100, Math.max(0, (remaining / limit) * 100)).toFixed(2));
};

const normalizeDateKey = (value) => {
  if (typeof value !== "string") return "";
  const match = value.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : "";
};

const timestampToMs = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric < 10_000_000_000 ? numeric * 1000 : numeric;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
};

export const normalizeEnvelope = (envelope, currentUsage = {keyName:''}) => {
  const wrapped = envelope?.fetchedAtMs !== undefined ? envelope : { usage: envelope ?? {} };
  const raw = wrapped.usage ?? {};
  const usageStats = raw.usage ?? {};
  const dailyUsage = raw.daily_usage ?? raw.dailyUsage ?? raw.days ?? [];
  const modelStats = raw.model_stats ?? raw.modelStats ?? raw.models ?? [];
  const quota = raw.quota ?? {};
  const today = raw.today ?? raw.today_usage ?? usageStats.today ?? {};
  const total = raw.total ?? raw.total_usage ?? usageStats.total ?? {};
  const rawRateLimits = raw.rate_limits ?? raw.rateLimits ?? [];
  const quotaLimit = numberValue(quota.limit, raw.limit);
  const fetchedAtMs = timestampToMs(wrapped.fetchedAtMs ?? wrapped.fetched_at_ms) ?? Date.now();
  const normalizedToday = {
    requests: numberValue(today.requests),
    tokens: numberValue(today.total_tokens, today.totalTokens, today.tokens),
    cost: numberValue(today.actual_cost, today.actualCost, today.cost),
  };
  const days = Array.isArray(dailyUsage)
    ? dailyUsage.filter(Boolean).map((day) => ({
        date: normalizeDateKey(day.date ?? day.day),
        cost: numberValue(day.actual_cost, day.actualCost, day.cost),
        requests: numberValue(day.requests),
        tokens: numberValue(day.total_tokens, day.totalTokens, day.tokens),
      })).filter((day) => day.date)
    : [];
  const snapshotDay = dateKeyInTimezone(new Date(fetchedAtMs));
  if ((raw.today ?? raw.today_usage ?? usageStats.today) && !days.some((day) => day.date === snapshotDay)) {
    days.push({ date: snapshotDay, ...normalizedToday });
  }

  const unit = String(raw.unit ?? quota.unit ?? "USD");
  const valid = raw.isValid !== false && raw.is_valid !== false && !raw.error
    && (raw.status === undefined || raw.status === "active")
    && (raw.mode === "unrestricted" || numberValue(quotaLimit, quota.remaining, raw.remaining, quota.used, raw.used,
      ...Object.values(normalizedToday), total.requests, total.total_tokens, total.tokens, total.actual_cost, total.cost) !== null);
  return {
    keyName: currentUsage.keyName,
    sourceId: wrapped.sourceId ?? null,
    revision: wrapped.revision ?? 0,
    status: valid ? "active" : "invalid",
    mode: !valid ? "unknown" : raw.mode === "unrestricted" ? "unrestricted"
      : (quotaLimit > 0 || raw.mode === "quota_limited") ? "quota_limited" : "unknown",
    unit: /^[a-z]{3}$/i.test(unit) ? unit.toUpperCase() : "USD",
    quota: {
      limit: quotaLimit,
      used: numberValue(quota.used, raw.used),
      remaining: numberValue(quota.remaining, raw.remaining),
    },
    today: normalizedToday,
    total: {
      requests: numberValue(total.requests),
      tokens: numberValue(total.total_tokens, total.totalTokens, total.tokens),
      cost: numberValue(total.actual_cost, total.actualCost, total.cost, quota.used),
    },
    days,
    models: normalizeModelStats(modelStats),
    rateLimits: Array.isArray(rawRateLimits)
      ? rawRateLimits.filter(Boolean).map((limit) => ({
          window: limit.window ?? "额度窗口",
          used: numberValue(limit.used),
          limit: numberValue(limit.limit),
          remaining: numberValue(limit.remaining, limit.limit != null && limit.used != null ? limit.limit - limit.used : null),
          resetAtMs: timestampToMs(limit.resetAtMs ?? limit.reset_at ?? limit.resetAt),
        }))
      : [],
    expiresAtMs: timestampToMs(raw.expires_at ?? raw.expiresAt),
    fetchedAtMs,
  };
};

export function updateKeyResetState(previous, usage, observedAtMs) {
  if (!usage.sourceId || usage.mode !== "quota_limited" || usage.quota.used == null) return {};
  if (previous.sourceId !== usage.sourceId) previous = {};
  const sameLimit = previous.quotaLimit > 0
    && Math.abs(previous.quotaLimit - usage.quota.limit) < 0.000001;
  const resetDetected = sameLimit && usage.quota.used + 0.000001 < previous.quotaUsed;
  return {
    sourceId: usage.sourceId,
    quotaLimit: usage.quota.limit,
    quotaUsed: usage.quota.used,
    observedAtMs,
    lastDetectedAtMs: resetDetected ? observedAtMs : previous.lastDetectedAtMs ?? null,
    previousUsed: resetDetected ? previous.quotaUsed : previous.previousUsed ?? null,
  };
}


export function accountView(usage) {
  const active = usage.status === "active";
  const unlimited = active && usage.mode === "unrestricted";
  const percent = quotaRemainingPercent(usage);
  const balance = !active ? "账号异常" : unlimited ? "不限额" :
    usage.quota.remaining == null ? "未提供" : formatMoney(usage.quota.remaining, 2, usage.unit);
  return {balance, percent, unlimited,
    label: !active ? "账号异常" : unlimited ? "不限额" : usage.mode === "quota_limited" ? "额度限制" : "额度未知"};
}

export const formatMoney = (value, digits = 2, currency = "USD") =>
  value == null ? "—" : new Intl.NumberFormat("zh-CN", {
    style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(value);

export function acceptsSnapshot(previous, incoming) {
  if (!incoming) return false;
  if (previous.revision || incoming.revision) return (incoming.revision ?? 0) > (previous.revision ?? 0);
  return !previous.fetchedAtMs || incoming.fetchedAtMs > previous.fetchedAtMs;
}
