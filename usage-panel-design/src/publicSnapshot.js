// Only anonymous public feeds use these slots. Historical editions share eight slots.
function slot(path) {
  const date = /^\/api\/v1\/dailies\/(\d{4}-\d{2}-\d{2})$/.exec(path);
  const name = date ? `edition-${Math.floor(Date.parse(date[1]) / 86400000) % 8}` : path;
  return `sub2api-public-v1:${name}`;
}
export function restorePublic(path) {
  try {
    const entry = JSON.parse(localStorage.getItem(slot(path)));
    const age = Date.now() - entry.time;
    return entry.path === path && age >= 0 && age < 7 * 86400000 && entry.data ? entry : null;
  } catch { return null; }
}
export function storePublic(path, entry) {
  try {
    const text = JSON.stringify({...entry, path});
    if (text.length < 180000) localStorage.setItem(slot(path), text);
  } catch { /* Storage may be full or disabled; the in-memory result is still usable. */ }
}
