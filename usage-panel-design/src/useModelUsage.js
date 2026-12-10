import { useEffect, useState } from "react";
import { normalizeModelUsage } from "./modelUsage.js";
import { fetchModelUsage } from "./tauriBridge.js";
import { fetchPreviewModelUsage } from "./previewUsage.js";

// Account aggregates are scoped to the current usage revision and kept in memory only.
const results = new Map();
const pending = new Map();
function read(key, period, native, previewFetchedAtMs) {
  if (!pending.has(key)) {
    const request = native ? fetchModelUsage(period.startDate, period.endDate)
      : fetchPreviewModelUsage(period.startDate, period.endDate, previewFetchedAtMs);
    pending.set(key, Promise.resolve(request).then(envelope => {
      const models = normalizeModelUsage(envelope, period);
      const result = {periodKey: period.key, status: "ready", models, error: null};
      if (results.size >= 16) results.delete(results.keys().next().value);
      results.set(key, result);
      return result;
    }).finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

export default function useModelUsage({ period, revision, native, previewFetchedAtMs }) {
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([native, revision, period.key, period.startDate, period.endDate]);
  useEffect(() => {
    if (results.has(key)) return;
    let active = true;
    read(key, period, native, previewFetchedAtMs).then(result => {
      if (active) setState({...result, key});
    }).catch(error => {
      if (active) setState({key, attempt, periodKey: period.key, status: "error", models: [], error: error?.message ?? String(error)});
    });
    return () => { active = false; };
  }, [key, attempt]);
  const current = results.get(key) ?? (state?.key === key && (state.status === "ready" || state.attempt === attempt) ? state
    : {periodKey: period.key, status: "loading", models: [], error: null});
  return {...current, retry: () => setAttempt(value => value + 1)};
}
