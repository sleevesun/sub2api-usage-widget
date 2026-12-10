import { categories, boardPath } from '../src/publicFeeds.js';

const boards = new Set(Object.keys(categories).flatMap(category => [false, true].map(prices => boardPath(category, prices))));
export function publicFeedPreview() {
  const configure = server => { server.middlewares.use('/public-feed', async (req, res) => {
    const path = req.url;
    const host = (path === '/model-iq-data.json' || path === '/assets/model-iq.js' || /^\/assets\/model-iq-metrics-[\da-f]{8,64}\.json$/.test(path)) ? 'https://geminiradar.com'
      : boards.has(path) || path === '/free-tokens.md' || /^\/api\/v1\/dailies\/(latest|\d{4}-\d{2}-\d{2})$/.test(path) ? 'https://aihot.news' : null;
    if (!host || req.method !== 'GET') { res.writeHead(404).end(); return; }
    try {
      const headers = {'Accept-Encoding': 'gzip'};
      if (req.headers['if-none-match']) headers['If-None-Match'] = req.headers['if-none-match'];
      const source = await fetch(host + path, {headers, redirect:'error', signal:AbortSignal.timeout(20000)});
      const tag = source.headers.get('etag');
      if (tag) res.setHeader('ETag', tag);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.writeHead(source.status).end(await source.text());
    } catch { res.writeHead(502).end('上游数据源不可用'); }
  });
  };
  return {name:'public-feed-preview', configureServer:configure, configurePreviewServer:configure};
}
