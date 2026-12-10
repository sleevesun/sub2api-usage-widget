import {useState} from 'react';
import ModelLogo from './ModelLogo.jsx';
import {valueFrontier} from './publicFeeds.js';

export function BoardTable({records, priceView, Link}) {
  const columns = [ ['score','评分'], ...(priceView ? [['blended','场景折算']] : []),
    ['cached','缓存命中价'], ['input','输入价格'], ['output','输出价格'],
    priceView ? ['context','上下文'] : ['released','上线日期'] ];
  return <div className="board-scroll" role="region" aria-label="模型榜单，可横向滚动" tabIndex={0}><table>
    <thead><tr><th scope="col">排名 / 模型</th>{columns.map(([key,label]) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
    <tbody>{records.map(row => <tr key={row.link}>
      <th scope="row"><div className="board-model"><small>{row.rank}</small><ModelLogo name={row.name} vendor={row.vendor}/><span><Link href={row.link}>{row.name}</Link><small>{row.vendor}</small></span></div></th>
      {columns.map(([key]) => <td key={key}>{(row[key] || '—').split(/(?=（)/).map((part,i) => i ? <small key={i}>{part}</small> : part)}</td>)}
    </tr>)}</tbody></table></div>;
}

function FrontierPlot({points, line, selected, onSelect}) {
  const minLog = Math.log10(points[0].cost) - 0.08;
  const maxLog = Math.log10(points.at(-1).cost) + 0.08;
  const scores = points.map(p => p.rating);
  const low = Math.floor(Math.min(...scores)) - 1, high = Math.ceil(Math.max(...scores)) + 1;
  const x = p => 35 + 365 * (Math.log10(p) - minLog) / (maxLog - minLog);
  const y = s => 170 - 145 * (s - low) / (high - low);
  const ticks = [];
  for (let exp=Math.floor(minLog); exp<=Math.ceil(maxLog); exp++) {
    for (const factor of [1,3]) { const tick = factor * 10 ** exp; if (x(tick)>=35 && x(tick)<=400) ticks.push(tick); }
  }
  const edge = line.map((p,i) => i ? `H ${x(p.cost)} V ${y(p.rating)}` : `M ${x(p.cost)} ${y(p.rating)}`).join(' ') + ` H ${x(points.at(-1).cost)}`;
  return <svg viewBox="0 0 420 190" role="group" aria-label="模型折算价与评分散点图">
    {[low, Math.round((high+low)/2), high].map(s => <g key={s}><line x1="35" x2="400" y1={y(s)} y2={y(s)}/><text x="27" y={y(s)+4} textAnchor="end">{s}</text></g>)}
    {ticks.map(t => <text key={t} x={x(t)} y="187" textAnchor="middle">{Number(t.toPrecision(3))}</text>)}
    <path className="front-area" d={`${edge} V 170 H ${x(line[0].cost)} Z`}/><path className="front-edge" d={edge}/>
    {points.map(p => <circle key={p.link} cx={x(p.cost)} cy={y(p.rating)} r={p.best===p.link ? 4.4 : 3.4}
      className={p.best===p.link ? 'front-dot' : 'model-dot'} onClick={()=>onSelect(p.link)}><title>{p.name} · {p.score} 分 · {p.blended}</title></circle>)}
    <circle className="front-ring" cx={x(selected.cost)} cy={y(selected.rating)} r="8"/>
  </svg>;
}

export function Frontier({records, category, Link}) {
  const [choice,setChoice] = useState('');
  const {points,line,skipped} = valueFrontier(records);
  const selected = points.find(p=>p.link===choice) || line.at(-1);
  const best = line.find(p=>p.link===selected?.best);
  return <section className="frontier-view">
    <div className="front-chart"><header><div><small>{category}榜 · 前 50 名</small><h3>预算与评分</h3></div>
      <div className="front-legend"><span>其他模型</span><b>斩杀线</b></div></header>
      {points.length < 2 ? <p>有评分且折算价大于零的模型不足两个，暂时无法绘图。</p> : <>
        <div className="front-axis">AIHOT 评分 ↑</div>
        <FrontierPlot points={points} line={line} selected={selected} onSelect={setChoice}/>
        <div className="front-axis x-axis">折算价（元 / 百万 Token，对数轴）→</div>
        <div className="front-inspector"><label className="front-picker"><ModelLogo name={selected.name} vendor={selected.vendor}/>
          <select aria-label="查看模型" value={selected.link} onChange={e=>setChoice(e.target.value)}>{points.map(p=><option key={p.link} value={p.link}>{p.name}</option>)}</select></label>
          <div aria-live="polite"><dl><div><dt>AIHOT 评分</dt><dd>{selected.score}</dd></div><div><dt>场景折算价</dt><dd>{selected.blended}</dd></div></dl>
            <p>{best===selected ? '斩杀线上的模型 · 当前预算最高分' : <>同预算最高 {best.score} 分 · <Link href={best.link}>{best.name}</Link></>}</p></div>
          <Link href={selected.link}>模型详情</Link></div>
      </>}
    </div>
    {points.length >= 2 && <section className="front-roster"><h3>斩杀线上的模型 <small>{line.length} 款</small></h3>
      <div className="front-columns"><span>模型 · 按预算递增</span><span>折算价</span><span>评分</span></div>
      <ol>{line.map(p=><li key={p.link}><button type="button" aria-pressed={selected===p} onClick={()=>setChoice(p.link)}>
        <span><ModelLogo name={p.name} vendor={p.vendor}/>{p.name}</span><span>{p.blended}</span><b>{p.score}</b></button></li>)}</ol></section>}
    {skipped>0 && <small>有 {skipped} 个模型因缺少评分、缺少折算价或价格为零而未绘入。</small>}
  </section>;
}
