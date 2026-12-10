import assert from 'node:assert/strict';
import { boardPath, httpsLink, parseFeed, parseOffers, apiOffer } from '../src/publicFeeds.js';
assert.equal(boardPath('专业办公',true), '/leaderboard/category/professional/prices.md');
const [row] = parseFeed('/leaderboard/prices.md', '| 1 | [Model](https://example.org/model) | Vendor | 1 | 2 | 3 | 4 | 5 | 6 |');
assert.equal(row.fields[3], '4');
assert.equal(httpsLink('javascript:alert(1)'),null);
assert.throws(()=>parseFeed('/free-tokens.md','# Empty'));
const [offer] = parseOffers('## 每天\n### 额度\n- 提供方：A\n- 能领多少：100\n- 能用在：API\n- 门槛：限产品内使用');
assert.equal(apiOffer(offer),false);
const filtered = parseFeed('/model-iq-data.json', JSON.stringify({round:{}, models:[
  {id:'gemini-3.8-flash', variants:[{id:'v'}]},
  {id:'mixed', variants:[{id:'gemini-3.8-high'}, {id:'argon-low'}, {id:'gemini-3.80-low'}]},
  {id:'empty-after-filter', variants:[{id:'gemini-3.8-flash-high'}]},
]}));
assert.deepEqual(filtered.models.map(m => [m.id, m.variants.map(v => v.id)]), [['mixed', ['gemini-3.80-low']]]);
const matrix=parseFeed('/model-iq-data.json',JSON.stringify({round:{},models:[{name:'Argon',variants:[]},{name:'Neon',variants:[{id:'Neon-low',effort:'low',score:null}]}]}));
assert.deepEqual(matrix.models.map(m=>m.name),['Neon']);assert.equal(matrix.models[0].variants[0].score,null);
console.log('Feed formats, category routes, API-only filter, HTTPS links and Gemini exclusions passed');

// Never attach telemetry from a different score revision or sum incomplete task costs.
const {enrichGemini} = await import('../src/geminiMetrics.js');
const raw = JSON.stringify({round:{id:'round1'},tasks:[{id:'t1'},{id:'t2'}],models:[{name:'Gemini',variants:[{id:'v'}]}]});
const base = parseFeed('/model-iq-data.json',raw);
const {createHash} = await import('node:crypto');
const telemetry = {schema:'gemini-iq-metrics/1', round_id:'round1', score_source_sha256:createHash('sha256').update(raw).digest('hex'), items:[{variant_id:'v',task_id:'t1',api_equivalent_usd:0,duration_seconds:30},{variant_id:'v',task_id:'t2',api_equivalent_usd:null,duration_seconds:60}]};
const read = async path => path.endsWith('.js') ? "const METRICS_URL = '/assets/model-iq-metrics-123456789abc.json';" : JSON.stringify(telemetry);
const measured = (await enrichGemini(base,raw,read)).models[0].variants[0];
assert.equal(measured.usd,null); assert.equal(measured.seconds,90);
telemetry.score_source_sha256='wrong revision';assert.equal(await enrichGemini(base,raw,read),base);
console.log('Matched Gemini telemetry, incomplete task coverage and revision mismatch passed');

const {boardRecords,valueFrontier} = await import('../src/publicFeeds.js');
const scoreRows = ['a','b'].map((link,i)=>({link,rank:String(i+1),fields:['60','2026-01-01','—']}));
const prices = [{link:'b',fields:['¥0','¥2','免费','¥1','1万','62']}];
const joined = boardRecords(scoreRows, prices, false);
assert.deepEqual(joined.map(r=>[r.link,r.score,r.input,r.cached]),[['a','60',undefined,undefined],['b','60','¥0','免费']]);
const rows = [['cheap','¥1','50'],['tied','¥2','60'],['lower','¥2','55'],['flat','¥3','60'],['high','¥4','70'],['free','免费','80'],['zero','¥0','80'],['missing','—','90'],['unrated','¥2','—']].map(([link,blended,score],i)=>({link,blended,score,rank:i+1}));
const result=valueFrontier([...rows,{link:'outside',blended:'¥0.01',score:'100',rank:51}]);
assert.deepEqual(result.line.map(p=>p.link),['cheap','tied','high']);
assert.equal(result.points.find(p=>p.link==='flat').best,'tied');
assert.equal(result.skipped,4);
console.log('Score/price model joins, frontier dominance, scope and missing/zero prices passed');
