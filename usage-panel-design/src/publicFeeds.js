export const categories = { 综合: '', 编程: '/category/coding', 科研: '/category/reasoning', 专业办公: '/category/professional', 知识问答: '/category/knowledge' };
export function boardPath(category, prices) { return `/leaderboard${categories[category]}${prices ? '/prices' : ''}.md`; }
export function httpsLink(text) {
  try { const url = new URL(text); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; } catch { return null; }
}
export function parseBoard(text, prices) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue;
    const [rank, title, vendor, ...fields] = line.replace(/^\||\|\s*$/g, '').split('|').map(v => v.trim());
    const model = /^\[([^\]]+)\]\((https:\/\/[^)]+)\)$/.exec(title);
    if (!model || fields.length < (prices ? 6 : 3)) continue;
    rows.push({ rank, name: model[1], link: httpsLink(model[2]), vendor, fields });
  }
  if (!rows.length) throw new Error('榜单格式有变化，请查看来源。');
  return rows;
}
export function parseOffers(text) {
  const offers = []; let heading = '', current;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('## ')) { heading = line.slice(3); current = null; }
    else if (line.startsWith('### ')) { current = { title: line.slice(4), heading, fields: {} }; offers.push(current); }
    else if (current) {
      const match = /^- ([^：]+)：(.+)$/.exec(line);
      if (match) current.fields[match[1]] = match[2];
    }
  }
  const valid = offers.filter(o => o.fields['提供方'] && o.fields['能领多少']);
  if (!valid.length) throw new Error('额度清单格式有变化，请查看来源。');
  return valid;
}
export function apiOffer({fields, title}) {
  const text = [title,fields['能用在'],fields['门槛'],fields['怎么领']].join(' ');
  return /API/i.test(text) && !/限产品内使用|不(?:可|能|支持)(?:用于|调用)?\s*API/i.test(text);
}
export function parseGemini(text) {
  const { models, round } = JSON.parse(text);
  if (!Array.isArray(models) || !round) throw new Error('Gemini 雷达数据格式有变化。');
  const included = ({id, name}) => !/argon|\bgemini[\s_-]*3\.8(?!\d)/i.test(`${id} ${name}`);
  const visible = models.filter(m => included(m) && Array.isArray(m.variants))
    .map(m => ({...m, variants: m.variants.filter(included)}))
    .filter(m => m.variants.length);
  return {round, models: visible};
}
export function parseFeed(path, text) {
  if (path === '/model-iq-data.json') return parseGemini(text);
  if (path === '/free-tokens.md') return parseOffers(text);
  if (path.startsWith('/leaderboard')) return parseBoard(text, path.endsWith('/prices.md'));
  const {report} = JSON.parse(text);
  if (!report?.date || !Array.isArray(report.sections)) throw new Error('日报格式有变化，请查看来源。');
  return report;
}

export function boardRecords(rows, priceRows, priceView) {
  const byModel = new Map((priceRows || []).map(row => [row.link, row.fields]));
  return rows.map(row => {
    const [input, output, cached, blended, context, priceScore] = byModel.get(row.link) || [];
    return {...row, input, output, cached, blended, context,
      score: priceView ? priceScore : row.fields[0], released: priceView ? null : row.fields[1]};
  });
}

export function valueFrontier(records) {
  const ranked = records.filter(row => Number(row.rank) <= 50);
  const points = [];
  for (const row of ranked) {
    const match = /^¥([\d]+(?:\.\d+)?)$/.exec(row.blended || '');
    if (!match || Number(match[1]) <= 0 || !/^\d+(?:\.\d+)?$/.test(row.score)) continue;
    points.push({...row, cost:Number(match[1]), rating:Number(row.score)});
  }
  points.sort((a,b) => a.cost - b.cost || b.rating - a.rating || Number(a.rank) - Number(b.rank));
  const line = [];
  for (const point of points) {
    if (!line.length || point.rating > line.at(-1).rating) line.push(point);
    point.best = line.at(-1).link;
  }
  return {points, line, skipped: ranked.length - points.length};
}
