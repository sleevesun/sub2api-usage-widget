import { useCallback, useEffect, useRef, useState } from "react";
import { createRadarLoader, normalizeRadarSnapshot } from "./radarBench.js";
import { readRadarSnapshot } from "./radarBenchTransport.js";

import { restorePublic, storePublic } from './publicSnapshot.js';


// Previous snapshots omitted entire model families before being stored.
const radarKey = '/codex-radar/all-models-v2';
function cachedRadar() {
  const saved = restorePublic(radarKey);
  try { return saved ? {...normalizeRadarSnapshot(saved.data), status:'cached'} : null; }
  catch { return null; }
}
let lastSnapshot = cachedRadar();
let lastReadAt = 0;
async function readRadar(force) {
  if (!force && lastSnapshot && Date.now() - lastReadAt < 60000) return lastSnapshot;
  const data = normalizeRadarSnapshot(await readRadarSnapshot(force));
  if (data.status !== 'stale') {
    lastReadAt = Date.now();
    lastSnapshot = data;
    storePublic(radarKey, {data, time:lastReadAt});
  }
  return data;
}
export function warmRadar() { return readRadar(false).catch(() => {}); }

export default function useRadarBench({ enabled, refreshMinutes = 10 }) {
  const [state, setState] = useState(() => ({ snapshot: lastSnapshot, loading: enabled && !lastSnapshot, error: null }));
  const loader = useRef(null);
  if (!loader.current) loader.current = createRadarLoader(readRadar, lastSnapshot);
  const mounted = useRef(false);
  const refresh = useCallback((force = true) => {
    if (!enabled || !mounted.current) return Promise.resolve();
    return loader.current.load(force, (next) => {
      if (!mounted.current) return;
      setState(next);
    });
  }, [enabled]);

  useEffect(() => {
    mounted.current = true;
    if (enabled) void refresh(false);
    return () => {
      mounted.current = false;
      loader.current.cancel();
    };
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled) return undefined;
    const minutes = Number.isFinite(refreshMinutes) && refreshMinutes > 0 ? refreshMinutes : 10;
    const timer = setInterval(() => { void refresh(false); }, minutes * 60000);
    return () => clearInterval(timer);
  }, [enabled, refreshMinutes, refresh]);

  return { ...state, refresh };
}
