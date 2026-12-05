// 數據：騰訊行情（非官方保證，以 script 標籤載入）
const $=id=>document.getElementById(id);
const store={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
function load(url,varName,charset){return new Promise((ok,no)=>{
  const s=document.createElement('script');let t=setTimeout(()=>end(new Error('逾時')),8000);
  function end(e){clearTimeout(t);s.remove();const v=window[varName];e?no(e):v===undefined?no(new Error('無數據')):ok(v)}
  delete window[varName];if(charset)s.charset=charset;s.onload=()=>end();s.onerror=()=>end(new Error('連線失敗'));s.src=url;document.body.appendChild(s)})}
async function quote(code){
  const f=(await load(`https://qt.gtimg.cn/q=${code}&_=${Date.now()}`,'v_'+code,'gbk')).split('~');
  if(f.length<38)throw new Error('格式改變');
  return {name:f[1],price:+f[3],pct:+f[32],time:f[30],amount:+f[37]/1e4};
}
const bars=rows=>rows.map(r=>({t:String(r[0]),o:+r[1],c:+r[2],h:+r[3],l:+r[4],v:+r[5]}));
async function daily(code){
  const v='d_'+code,r=await load(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?_var=${v}&param=${code},day,,,640,qfq`,v);
  const d=r.data[code];return bars(d.qfqday||d.day);
}
async function five(code){
  const v='m_'+code,r=await load(`https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${code},m5,,320&_var=${v}`,v);
  return bars(r.data[code].m5);
}
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const pc=x=>(x*100).toFixed(1)+'%';
const cls=x=>x>=0?'up':'dn';
// 上海時間
const now=()=>new Date(Date.now()+8*36e5).toISOString().replace(/\D/g,'').slice(0,14);
function trading(){const d=new Date(Date.now()+8*36e5),m=d.getUTCHours()*60+d.getUTCMinutes();return d.getUTCDay()%6!==0&&((m>=570&&m<=690)||(m>=780&&m<=900))}
function stale(t){const n=now();if(!trading())return false;const sec=s=>s.slice(8,10)*3600+s.slice(10,12)*60+ +s.slice(12,14);return t.slice(0,8)!==n.slice(0,8)||sec(n)-sec(t)>180}

async function market(){
  const codes=['sh000001','sz399001','sz399006'];
  const rows=await Promise.all(codes.map(async c=>{const q=await quote(c),k=await daily(c),x=indicators(k);
    return {...q,above:q.price>last(x.ma21),macd:last(x.dif)>last(x.dea)}}));
  const score=rows.reduce((s,r)=>s+r.above+r.macd,0);
  const state=score>=5?'進攻環境':score>=3?'結構性／震盪':'風險環境';
  $('mkt').innerHTML=`<div class="tag">${state}（${score}/6）</div>`+rows.map(r=>`<div>${esc(r.name)} <span class="${cls(r.pct)}">${r.price} ${r.pct}%</span> <span class="m">${r.above?'MA21上':'MA21下'}</span></div>`).join('')+'<div class="m">只按三大指數趨勢評分，未計漲跌家數、漲跌停。</div>';
  return {state,score};
}
async function stock(code,mkt,held){
  const q=await quote(code),k=await daily(code),x=indicators(k),i=k.length-1;
  let {tag,why}=decide(k,x,i,held);
  if(tag==='強勢買入候選'&&mkt.score<3){tag='等待確認';why=[...why,'大盤偏弱，降級']}
  let m5='5分鐘數據攞唔到';
  try{const m=await five(code),y=indicators(m),day=last(m).t.slice(0,8),t=m.filter(b=>b.t.startsWith(day));
    const vwap=t.reduce((s,b)=>s+(b.h+b.l+b.c)/3*b.v,0)/t.reduce((s,b)=>s+b.v,0);
    const a=last(m).c>vwap,b=last(y.dif)>last(y.dea);
    m5=`5分鐘：${a&&b?'買方佔優':!a&&!b?'賣方佔優':'震盪等待'}（估算均價 ${vwap.toFixed(2)}）`}catch{}
  const old=stale(q.time);if(old){tag='數據過時，暫停信號';why=[]}
  const bt=backtest(k,code),t=q.time;
  if(!old&&tag!=='數據不足'){const log=store.get('log',[]),day=k[i].t;
    if(!log.some(r=>r.day===day&&r.code===code&&r.tag===tag)){log.push({day,time:t,code,tag,price:q.price,market:mkt.state,intraday:trading()});store.set('log',log.slice(-3000))}}
  const html=`<div class="c"><b>${esc(q.name)}</b> ${code} <span class="${cls(q.pct)}">${q.price} ${q.pct}%</span>
  <div class="tag">${tag}${trading()?'（盤中，未收市）':''}</div><div>${why.join('、')||'—'}</div><div>${m5}</div>
  <div class="m">MA21 ${last(x.ma21)?.toFixed(2)??'—'}｜上軌 ${last(x.up)?.toFixed(2)??'—'}｜下軌 ${last(x.low)?.toFixed(2)??'—'}｜ATR ${last(x.atr)?.toFixed(2)??'—'}｜RSI ${last(x.rsi).toFixed(0)}｜KDJ ${last(x.K).toFixed(0)}/${last(x.D).toFixed(0)}</div>
  <div class="m">回測（約 ${k.length} 日）：${bt.n} 次，勝率 ${pc(bt.win)}，累計 ${pc(bt.total)}，按平倉計最大回撤 ${pc(bt.dd)}${bt.open?'，另有1筆未平倉未計':''}${bt.n<30?'。樣本太少，唔可靠':''}</div>
  <div class="m">行情時間 ${t}</div><label class="m"><input type="checkbox" data-h="${code}" ${held?'checked':''} style="width:auto"> 我持有呢隻</label></div>`;
  const plan=old?`${esc(q.name)}：數據過時，無預案`:`${esc(q.name)}：${tag}。MA21 ${last(x.ma21)?.toFixed(2)}，布林上軌 ${last(x.up)?.toFixed(2)}`;
  return {html,plan};
}
let busy=false;
async function refresh(){
  if(busy)return;busy=true;$('st').textContent='更新中…';
  try{
    const codes=store.get('codes',[]),holds=store.get('holds',[]);
    const mkt=await market();
    const out=await Promise.all(codes.map(c=>stock(c,mkt,holds.includes(c)).catch(e=>({html:`<div class="c">${c}：攞唔到數據（${esc(e.message)}）</div>`,plan:`${c}：無數據`}))));
    $('stocks').innerHTML=out.map(o=>o.html).join('')||'<div class="m">未加自選股</div>';
    $('plan').innerHTML=`<div>大盤：${mkt.state}</div>`+out.map(o=>`<div>${o.plan}</div>`).join('')+'<div class="m">高開唔追；平開睇15–30分鐘；低開檢查支持位。收市後更新先作準。</div>';
    $('st').textContent='已更新 '+now().slice(8,10)+':'+now().slice(10,12);
  }catch(e){$('st').textContent='更新失敗：'+e.message+'。唔好用畫面上嘅舊信號。';$('mkt').textContent='無數據';$('stocks').innerHTML='';$('plan').textContent='無數據'}
  busy=false;
}
$('list').value=store.get('codes',[]).join(',');
$('go').onclick=()=>{store.set('codes',[...new Set($('list').value.split(/[,，\s]+/).map(fullCode).filter(Boolean))].slice(0,10));refresh()};
$('stocks').onchange=e=>{const c=e.target.dataset.h;if(!c)return;const h=store.get('holds',[]).filter(x=>x!==c);if(e.target.checked)h.push(c);store.set('holds',h);refresh()};
$('exp').onclick=()=>{const rows=store.get('log',[]),a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['﻿day,time,code,tag,price,market,intraday\n'+rows.map(r=>Object.values(r).join(',')).join('\n')],{type:'text/csv'}));a.download='signals.csv';a.click()};
refresh();setInterval(()=>{if(trading()&&!document.hidden)refresh()},60000);
