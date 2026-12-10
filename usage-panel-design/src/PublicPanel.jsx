import {scoreHeatmap} from './radarBench.js';
import ModelLogo from './ModelLogo.jsx';
import { useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { categories, boardPath, boardRecords, httpsLink, apiOffer } from './publicFeeds.js';
import {BoardTable, Frontier} from './AihotBoard.jsx';
import usePublicFeed from './usePublicFeed.js';

function Link({href,children}) {
  const [error,setError]=useState(''); const url=httpsLink(href);
  if (!url) return null;
  return <><a href={url} target="_blank" rel="noopener noreferrer" onClick={event=>{if(isTauri()){event.preventDefault();invoke('open_feed_link',{url}).catch(()=>setError('无法打开浏览器'));}}}>{children} ↗</a>{error && <small role="alert">{error}</small>}</>;
}
function Choices({values,value,onChange,label}) {
  return <div className="feed-choices" role="group" aria-label={label}>{values.map(v=><button type="button" key={v} aria-pressed={v===value} onClick={()=>onChange(v)}>{v}</button>)}</div>;
}
function NewsStory({item, summary}) {
  const [expanded, setExpanded] = useState(false);
  const characters = Array.from(summary);
  const long = characters.length > 140;
  const excerpt = characters.slice(0, 120).join('');
  const preview = excerpt.match(/^.*[。！？]/su)?.[0] || `${excerpt}…`;
  return <article className="news-story">
    <h4>{item.title}</h4>
    {summary && <p>{long && !expanded ? preview : summary}</p>}
    <footer>
      <span>{item.source?.name || 'AIHOT'}</span>
      {long && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '收起摘要' : '展开摘要'}</button>}
      <Link href={item.links?.original || item.links?.aihot}>阅读原文</Link>
    </footer>
  </article>;
}
function Daily({report}) {
  const groups = [...report.sections, {label:'快讯', items:report.flashes}, {label:'重点回顾', items:report.highlights}];
  const lead = report.lead;
  const stories = groups.flatMap(group => group.items || []);
  const first = stories.find(item => item.title === lead?.title);
  const summaries = new Map();
  for (const item of stories) {
    if (item.id != null && typeof item.summary === 'string' && item.summary.trim()) summaries.set(item.id, item.summary.trim());
  }
  return <div className="news-edition">
    <article className="edition-lead">
      <div className="edition-date"><b>本期头条</b><time>{report.date}</time></div>
      <h2>{lead?.title}</h2><p>{lead?.leadParagraph}</p>
      <Link href={first?.links?.original || report.links?.aihot}>{first?.source?.name || '阅读本期'}</Link>
    </article>
    {groups.map((group,index) => {
      const items = (group.items || []).filter(item => item.title !== lead?.title);
      if (!items.length) return null;
      return <section key={index} className="news-section"><h3>{group.label}<small>{items.length} 条</small></h3>
        {items.map((item,i) => <NewsStory key={`${report.date}:${item.id ?? i}`} item={item}
          summary={(typeof item.summary === 'string' && item.summary.trim()) || summaries.get(item.id) || ''}/>)}
      </section>;
    })}
  </div>;
}
function OfferNotes({fields, keys}) {
  return <div className="offer-description">{keys.filter(k => fields[k]).map(k =>
    <p key={k}><b>{k}</b> {fields[k]}</p>)}</div>;
}

function Offers({items,onlyApi,layout}) {
  const visible=onlyApi ? items.filter(apiOffer) : items;
  const groups = new Map();
  for (const item of visible) {
    if (!groups.has(item.heading)) groups.set(item.heading, []);
    groups.get(item.heading).push(item);
  }
  return <div className="offer-groups">{!visible.length && <p>当前没有符合条件的活动。</p>}
    {[...groups].map(([heading,group]) => <section key={heading}>
      <h3>{heading.replace(/（\d+ 个）$/,'')}<small>{group.length} 项</small></h3>
      <div className={layout === 'card' ? 'offer-grid' : 'offer-list'}>{group.map((item,i) => {
        const f=item.fields;
        const value=f['能领多少'].split(/[（(]/)[0].trim() || f['能领多少'];
        if (layout === 'list') return <article className="offer-row" key={item.title + i}>
          <details><summary><span className="offer-title"><strong>{item.title}</strong><small>{f['提供方']}</small></span>
            <b className="offer-amount">{value}</b></summary>
            <OfferNotes fields={f} keys={['能领多少','能用在','门槛','有效期','怎么领','核实']}/>
          </details><Link href={f['去领']}>去领取</Link>
        </article>;
        return <article className="offer-card" key={i}>
          <header><small>{f['提供方']}</small>{apiOffer(item) && <span>API 可用</span>}</header>
          <strong className="offer-value">{value}</strong><h4>{item.title}</h4>
          <dl>{['门槛','有效期'].filter(k=>f[k]).map(k=><div key={k}><dt>{k}</dt><dd>{f[k]}</dd></div>)}</dl>
          <footer><details><summary>领取说明</summary><OfferNotes fields={f} keys={['能领多少','能用在','怎么领','核实']}/></details><Link href={f['去领']}>去领取</Link></footer>
        </article>;
      })}</div>
    </section>)}
  </div>;
}
function Gemini({data:{models,round}}) {
  const levels=[...new Set(models.flatMap(m=>m.variants.map(v=>v.effort)))];
  if (!levels.length) return <p>本轮暂无可展示的模型。</p>;
  const scored = models.flatMap(m => m.variants).filter(v => Number.isFinite(v.score));
  const heat = scoreHeatmap(scored.map(v => ({score150:v.score})), 'round');
  return <section className="gemini-heat"><header><h3>智商得分热力图</h3><small>满分 {round.score_max} · {round.published_at?.slice(0,10)}</small></header>
    {scored.length > 0 && <div className="gemini-scale"><span>本轮分布</span>{heat.min}<span className="rh-swatches">{heat.bands.map(b => <i key={b.level} data-heat={b.level} title={b.label}/>)}</span>{heat.max}</div>}
    <div className="gemini-scroll" tabIndex={0} role="region" aria-label="按模型和档位查看总分、费用、耗时"><table>
      <thead><tr><th>模型</th>{levels.map(level=><th key={level}>{level.toUpperCase()}</th>)}</tr></thead>
      <tbody>{models.map(m=><tr key={m.id}><th scope="row"><ModelLogo name={m.name}/>{m.name}</th>
        {levels.map(level=>{
          const v=m.variants.find(v=>v.effort===level);
          return <td key={level} data-heat={Number.isFinite(v?.score)?heat.level(v.score):undefined}>
            {v ? <div className="gemini-cell"><strong>{Number.isFinite(v.score)?v.score.toFixed(2):'待评分'}</strong>
              <span title="API 等价估算费用">{Number.isFinite(v.usd)?`$${v.usd.toFixed(v.usd < 0.1 ? 4 : 2)}`:'费用 —'}</span>
              <span title="执行耗时">{Number.isFinite(v.seconds)?`${(v.seconds/60).toFixed(1)} 分钟`:'耗时 —'}</span></div> : '无此档位'}
          </td>;
        })}</tr>)}</tbody>
    </table></div><p><small>费用和耗时均为本轮题目合计。缺少记录的指标显示为 —。</small></p></section>;
}
export default function PublicPanel({page}) {
  const [category,setCategory]=useState('综合'),[mode,setMode]=useState('评分榜'),[date,setDate]=useState(''),[filter,setFilter]=useState('全部');
  const layoutKey = 'sub2api.offers.layout';
  const [layout,setLayout] = useState(() => {
    try { return localStorage.getItem(layoutKey) === 'card' ? 'card' : 'list'; }
    catch { return 'list'; }
  });
  function chooseLayout(label) {
    const next = label === '卡片' ? 'card' : 'list';
    setLayout(next);
    try { localStorage.setItem(layoutKey, next); } catch { /* Keep session preference. */ }
  }
  const priceSource=mode!=='评分榜';
  const paths={models:boardPath(category,priceSource),daily:`/api/v1/dailies/${date||'latest'}`,offers:'/free-tokens.md',gemini:'/model-iq-data.json'};
  const feed=usePublicFeed(paths[page]);
  const needsPrices = page==='models' && !priceSource;
  const extra = usePublicFeed(needsPrices ? boardPath(category,true) : null);
  const loading = feed.loading || (needsPrices && extra.loading);
  const refresh = () => { feed.refresh(); if (needsPrices) extra.refresh(); };
  const records = page==='models' && feed.data ? boardRecords(feed.data, priceSource ? feed.data : extra.data, priceSource) : [];
  const source=page==='gemini'?'https://geminiradar.com/model-iq/':page==='daily'?feed.data?.links?.aihot || 'https://aihot.news/daily':`https://aihot.news${paths[page].replace(/\.md$/,'')}`;
  return <div className="public-panel"><div className="feed-toolbar"><Link href={source}>{page==='gemini'?'GeminiRadar':'AIHOT'} 来源</Link>{feed.data && feed.fromDisk && <small>上次读取 {new Date(feed.time).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'})}</small>}<button type="button" disabled={loading} onClick={refresh}>{loading?'读取中…':'刷新'}</button></div>
    {page==='models'&&<><Choices label="榜单分类" values={Object.keys(categories)} value={category} onChange={setCategory}/><Choices label="指标" values={['评分榜','API 价格','斩杀线']} value={mode} onChange={setMode}/><p className="board-unit">官方 API 价格 · 人民币 / 百万 Token</p></>}
    {page==='daily'&&<div className="feed-toolbar"><label>日报日期 <input type="date" aria-label="日报日期" value={date||feed.data?.date||''} onChange={e=>setDate(e.target.value)}/></label><button onClick={()=>setDate('')}>最近一期</button></div>}
    {page==='offers'&&<div className="offers-controls"><Choices label="额度范围" values={['全部','可用于 API']} value={filter} onChange={setFilter}/><Choices label="活动布局" values={['列表','卡片']} value={layout === 'card' ? '卡片' : '列表'} onChange={chooseLayout}/></div>}
    {needsPrices && extra.error && <p role="alert">价格读取失败 · {extra.data ? '显示上次价格' : '可点刷新重试'}</p>}
    {feed.error&&<p role="alert">{feed.error}{feed.data?' · 显示上次读取的内容':''}</p>}
    {feed.data&&(page==='models'?(mode==='斩杀线' ? <Frontier key={category} category={category} records={records} Link={Link}/> : <BoardTable records={records} priceView={priceSource} Link={Link}/>):page==='daily'?<Daily report={feed.data}/>:page==='offers'?<Offers layout={layout} items={feed.data} onlyApi={filter!=='全部'}/>:<Gemini data={feed.data}/>)}
  </div>;
}
