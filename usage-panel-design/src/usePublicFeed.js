import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { restorePublic, storePublic } from './publicSnapshot.js';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { parseFeed } from './publicFeeds.js';

import { enrichGemini } from './geminiMetrics.js';

async function read(path, etag) {
  if (isTauri()) return invoke('read_public_feed', {path, etag});
  const res = await fetch(`/public-feed${path}`, {credentials:'omit', headers:etag ? {'If-None-Match':etag} : {}});
  if (!res.ok && res.status !== 304) throw new Error(`来源返回 HTTP ${res.status}`);
  return {body:res.status === 304 ? null : await res.text(), etag:res.headers.get('etag')};
}
const cache = new Map(), pending = new Map(), listeners = new Map();
const empty = Object.freeze({loading:true});
function snapshot(path) {
  if (!path) return empty;
  if (!cache.has(path)) {
    const saved = restorePublic(path);
    publish(path, saved ? {...saved, fromDisk:true} : empty, false);
  }
  return cache.get(path);
}
function publish(path, entry, notify = true) {
  cache.delete(path);
  cache.set(path, entry);
  if (cache.size > 48) {
    const oldest = [...cache.keys()].find(key => key !== path && !listeners.has(key) && !pending.has(key));
    if (oldest) cache.delete(oldest);
  }
  if (notify) listeners.get(path)?.forEach(fn => fn());
}
function subscribe(path, fn) {
  if (!listeners.has(path)) listeners.set(path, new Set());
  const group = listeners.get(path);
  group.add(fn);
  return () => { group.delete(fn); if (!group.size) listeners.delete(path); };
}
async function load(path, force = false) {
  if (!path) return;
  if (pending.has(path)) return pending.get(path);
  const previous = snapshot(path);
  if (!force && !previous.fromDisk && !previous.error && Date.now() - previous.time < 300000) return;
  publish(path, {...previous, loading:true, error:null});
  const request = (async () => {
    const gemini = path === '/model-iq-data.json';
    // Discover the telemetry URL while the score request is in flight.
    const script = gemini ? read('/assets/model-iq.js', null).then(reply => reply.body).catch(() => '') : null;
    const reply = await read(path, gemini ? null : previous.etag);
    let data = reply.body === null && previous.data ? previous.data : parseFeed(path, reply.body);
    if (gemini) {
      if (!previous.data || previous.data.round.id !== data.round.id) {
        const scores = {data, time: Date.now()};
        storePublic(path, scores);
        publish(path, {...scores, loading:true});
      }
      data = await enrichGemini(data, reply.body, async resource => resource === '/assets/model-iq.js' ? script : (await read(resource,null)).body);
    }
    const next = {data, time:Date.now(), etag:reply.etag || (reply.body === null ? previous.etag : null)};
    publish(path,next);
    storePublic(path,next);
  })().catch(error => publish(path, {...snapshot(path),loading:false,error:String(error?.message || error)}))
    .finally(() => pending.delete(path));
  pending.set(path,request);
  return request;
}
const defaults = {models:['/leaderboard.md','/leaderboard/prices.md'], daily:['/api/v1/dailies/latest'],
  offers:['/free-tokens.md'], gemini:['/model-iq-data.json']};
export function warmPublicPage(page) {
  return Promise.all((defaults[page] || []).map(path => load(path)));
}
export default function usePublicFeed(path) {
  const listen = useCallback(fn => subscribe(path,fn),[path]);
  const get = useCallback(() => snapshot(path),[path]);
  const view = useSyncExternalStore(listen,get,get);
  useEffect(() => { void load(path); },[path]);
  return {...view, refresh:() => load(path,true)};
}
