import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createLocalTpsLoader } from "./localTps.js";
import { getLocalCodexTps, setLocalCodexTpsEnabled } from "./tauriBridge.js";

export default function useLocalTps({ period, native }) {
  const [snapshot, setSnapshot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [operationError, setOperationError] = useState(null);
  const periodRef = useRef(period);
  periodRef.current = period;
  const mounted = useRef(false);
  const mutation = useRef(false);
  const loader = useMemo(() => createLocalTpsLoader(getLocalCodexTps), []);
  const refresh = useCallback(() => {
    if (!native || mutation.current) return Promise.resolve();
    return loader.load(periodRef.current, next => { if (mounted.current) setSnapshot(next); });
  }, [loader, native]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
      loader.cancel();
    };
  }, [loader, refresh, native, period.key]);

  useEffect(() => {
    if (!native || !snapshot?.enabled) return;
    let timer;
    const updateVisibility = () => {
      clearInterval(timer);
      if (!document.hidden) timer = setInterval(refresh, 10_000);
    };
    const resume = () => {
      updateVisibility();
      if (!document.hidden) void refresh();
    };
    updateVisibility();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
    };
  }, [native, snapshot?.enabled, refresh]);

  const setEnabled = useCallback(async enabled => {
    if (!native || mutation.current) return;
    mutation.current = true;
    setBusy(true); setOperationError(null); loader.cancel();
    try { await setLocalCodexTpsEnabled(enabled); }
    catch (error) { if (mounted.current) setOperationError(error?.message ?? String(error)); }
    finally {
      mutation.current = false;
      if (mounted.current) { setBusy(false); await refresh(); }
    }
  }, [native, loader, refresh]);

  const current = !native ? { status: "preview", enabled: false, models: [], recordedSamples: 0 }
    : snapshot?.periodKey === period.key ? snapshot
      : { status: "loading", enabled: null, models: [], recordedSamples: 0 };
  return { ...current, busy, operationError, setEnabled, retry: refresh };
}
