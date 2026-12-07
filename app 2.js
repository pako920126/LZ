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
  const raw=rows.reduce((s,r)=>s+r.above+r.macd,0);
  // 急跌降級：任一指數跌3%或以上當風險；跌1.5%或以上最多當震盪
  const worst=Math.min(...rows.map(r=>r.pct)),score=worst<=-3?Math.min(raw,2):worst<=-1.5?Math.min(raw,4):raw;
  const state=score>=5?'進攻環境':score>=3?'結構性／震盪':'風險環境';
  $('mkt').innerHTML=`<div class="tag">${state}（${score}/6）</div>`+rows.map((r,j)=>`<div><a href="chart.html?code=${['sh000001','sz399001','sz399006'][j]}" style="color:#ffc94d">${esc(r.name)} K線卦象 ›</a> <span class="${cls(r.pct)}">${r.price} ${r.pct}%</span> <span class="m">${r.above?'MA21上':'MA21下'}</span></div>`).join('')+'<div class="m">按三大指數趨勢評分，急跌會降級；未計漲跌家數、漲跌停。</div>';
  return {state,score};
}
// 周K卦象（研究用，唔影響買賣信號）：陽線=陽爻；最新一週=初爻
const TRI=['111','110','101','100','011','010','001','000']; // 乾兌離震巽坎艮坤（由下至上）
const GUA=['乾為天,澤天夬,火天大有,雷天大壯,風天小畜,水天需,山天大畜,地天泰','天澤履,兌為澤,火澤睽,雷澤歸妹,風澤中孚,水澤節,山澤損,地澤臨','天火同人,澤火革,離為火,雷火豐,風火家人,水火既濟,山火賁,地火明夷','天雷无妄,澤雷隨,火雷噬嗑,震為雷,風雷益,水雷屯,山雷頤,地雷復','天風姤,澤風大過,火風鼎,雷風恒,巽為風,水風井,山風蠱,地風升','天水訟,澤水困,火水未濟,雷水解,風水渙,坎為水,山水蒙,地水師','天山遯,澤山咸,火山旅,雷山小過,風山漸,水山蹇,艮為山,地山謙','天地否,澤地萃,火地晉,雷地豫,風地觀,水地比,山地剝,坤為地'].map(r=>r.split(','));
function guaAt(k,i){const b=[0,1,2,3,4,5].map(j=>k[i-j].c>=k[i-j].o?'1':'0').join('');return GUA[TRI.indexOf(b.slice(0,3))][TRI.indexOf(b.slice(3))]}
const weekId=ms=>Math.floor((ms/864e5+3)/7);
function closedWeeks(k){const d=new Date(Date.now()+8*36e5),day=d.getUTCDay(),open=day>=1&&(day<5||(day===5&&d.getUTCHours()<15));
  return open&&weekId(Date.parse(last(k).t))===weekId(d.getTime())?k.slice(0,-1):k}
function guaStats(k){const name=guaAt(k,k.length-1);
  const rows=[1,4,8].map(h=>{const hit=[],all=[];for(let i=5;i+h<k.length;i++){const r=k[i+h].c/k[i].c-1;all.push(r);if(guaAt(k,i)===name)hit.push(r)}
    const f=a=>a.length?`升 ${pc(a.filter(x=>x>0).length/a.length)}，平均 ${pc(a.reduce((s,x)=>s+x,0)/a.length)}`:'無紀錄';
    return `之後${h}週：同卦 ${hit.length} 次，${f(hit)}｜任何一週 ${f(all)}`});
  return {name,rows,weeks:k.length}}
async function weekly(code){
  const v='w_'+code,r=await load(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?_var=${v}&param=${code},week,,,640,qfq`,v);
  const d=r.data[code];return bars(d.qfqweek||d.week);
}
async function guaHtml(code){
  try{const k=closedWeeks(await weekly(code));if(k.length<20)return '<div class="m">周K太少，唔排卦</div>';const g=guaStats(k);
    return `<div>周K卦象：${g.name}</div><div class="m">${g.rows.join('<br>')}<br>共 ${g.weeks} 週。研究用；次數少或者同「任何一週」差唔多，即係睇唔出作用。</div>`}
  catch{return '<div class="m">卦象：周K攞唔到</div>'}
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
  const rp0=riskPlan(k,x,mkt.score),pbt=backtestPB(k,code),cap=+store.get('cap',0),rk=+store.get('rp',0)/100;
  let riskHtml='<div class="m">風險／買點：數據不足</div>';
  if(rp0){const f=v=>v.toFixed(2),ps=(e,s)=>{const p=position(cap,rk,e,s);return p?(p.shares>0?`建議最多 ${p.shares} 股（約 ${Math.round(p.cost)} 元，止蝕約虧 ${Math.round(p.loss)} 元）`:'按你嘅風險預算買唔到一手'):'（填本金同風險%先計股數）'};
    riskHtml=`<div style="margin-top:6px"><b>風險：${rp0.level}</b> <span class="m">（${rp0.score}分）${rp0.why.join('、')||'未見明顯風險因素'}</span></div>
    <div>回踩買區：${rp0.pb.valid?`${f(rp0.pb.lo)}–${f(rp0.pb.hi)}，止蝕 ${f(rp0.pb.stop)}`:'暫無（未企穩MA60上／MA21未高過MA60）'} <span class="m">${rp0.pb.valid?rp0.where:''}</span></div>
    ${rp0.pb.valid?`<div class="m">${ps(rp0.pb.entry,rp0.pb.stop)}</div>`:''}
    <div>突破參考：升穿 ${f(rp0.bo.entry)} 並放量，止蝕 ${f(rp0.bo.stop)}</div><div class="m">${ps(rp0.bo.entry,rp0.bo.stop)}</div>
    <div class="m">回踩買區歷史測試：${pbt.n} 次，勝率 ${pc(pbt.win)}，平均每次 ${pc(pbt.avg)}，累計 ${pc(pbt.total)}，最大回撤 ${pc(pbt.dd)}${pbt.n<30?'。樣本太少，唔可靠':''}</div>
    <div class="m">止蝕價可能因跳空或跌停無法成交；A股T+1，買入當日唔可以賣。</div>`}
  charts[code]={k,x,rp:rp0};
  const bot=botEngine(k,x,code),jn=judgeNow(k,x),lm=bot&&bot.marks.length?bot.marks[bot.marks.length-1]:null,fresh=!!lm&&lm.i===k.length-1&&!old,f2=v=>v.toFixed(2);
  let botHtml='<div class="m">機器人：數據不足</div>';
  if(bot&&jn){const st=bot.stats;botHtml=`<div style="margin-top:6px"><b>機器人</b>：${fresh?`<span class="tag">今日出現${lm.type==='B'?'買入':'賣出'}確認信號</span>（${lm.why.join('、')}）${trading()?'，盤中未收市，收市後先作準':''}${lm.type==='B'&&mkt.score<3?'；大盤偏弱，信號降級':''}`:'今日冇新信號'}</div>
    <div>現況：<b>${jn.verdict}</b> <span class="m">（洗盤證據 ${jn.wash}／動能減弱證據 ${jn.weak}；支持 ${f2(jn.support)}，壓力 ${f2(jn.resist)}）</span></div>
    <div class="m">機器人歷史模擬：${st.n} 次，勝率 ${pc(st.win)}，累計 ${pc(st.total)}，同期買入持有 ${pc(st.hold)}${st.n<30?'。樣本太少，唔可靠':''}</div>`}
  const meta={sig:fresh?lm.type:null,name:q.name,code,tag,risk:rp0?rp0.level:'—',inZone:!!(rp0&&rp0.inZone),old};
  const html=`<div class="c"><b>${esc(q.name)}</b> ${code} <span class="${cls(q.pct)}">${q.price} ${q.pct}%</span>
  <div class="tag">${tag}${trading()?'（盤中，未收市）':''}</div><div>${why.join('、')||'—'}</div><div>${m5}</div>
  <div class="m">MA21 ${last(x.ma21)?.toFixed(2)??'—'}｜上軌 ${last(x.up)?.toFixed(2)??'—'}｜下軌 ${last(x.low)?.toFixed(2)??'—'}｜ATR ${last(x.atr)?.toFixed(2)??'—'}｜RSI ${last(x.rsi).toFixed(0)}｜KDJ ${last(x.K).toFixed(0)}/${last(x.D).toFixed(0)}</div>
  <div class="m">回測（約 ${k.length} 日）：${bt.n} 次，勝率 ${pc(bt.win)}，累計 ${pc(bt.total)}，按平倉計最大回撤 ${pc(bt.dd)}${bt.open?'，另有1筆未平倉未計':''}${bt.n<30?'。樣本太少，唔可靠':''}</div>
  <canvas data-k="${code}" style="width:100%;height:240px;margin-top:8px"></canvas>
  <div style="margin-top:4px"><a href="chart.html?code=${code}" style="color:#ffc94d">放大睇完整K線（EXPMA、九轉、MACD、KDJ）›</a></div>
  ${botHtml}
  ${riskHtml}
  ${await guaHtml(code)}
  <div class="m">行情時間 ${t}</div><label class="m"><input type="checkbox" data-h="${code}" ${held?'checked':''} style="width:auto"> 我持有呢隻</label></div>`;
  const plan=old?`${esc(q.name)}：數據過時，無預案`:`${esc(q.name)}：${tag}。MA21 ${last(x.ma21)?.toFixed(2)}，布林上軌 ${last(x.up)?.toFixed(2)}`;
  return {html,plan,meta};
}

// ===== K線圖（最近80日，紅升綠跌）=====
const charts={};
function drawK(cv,d){
  const dpr=window.devicePixelRatio||1,W=cv.clientWidth,H=cv.clientHeight;cv.width=W*dpr;cv.height=H*dpr;
  const g=cv.getContext('2d');g.scale(dpr,dpr);
  const n=80,all=d.k,k=all.slice(-n),off=all.length-k.length,x=d.x,rp=d.rp,R=52,ph=H*.76,vt=H*.8;
  let hi=Math.max(...k.map(b=>b.h)),lo=Math.min(...k.map(b=>b.l));
  if(rp&&rp.pb.valid){lo=Math.min(lo,rp.pb.stop)}
  const m=(hi-lo)*.04;hi+=m;lo-=m;
  const y=v=>(hi-v)/(hi-lo)*ph,cw=(W-R)/k.length,X=i=>i*cw+cw/2;
  g.font='11px -apple-system,sans-serif';g.textBaseline='middle';
  if(rp&&rp.pb.valid){g.fillStyle='rgba(255,201,77,.16)';g.fillRect(0,y(rp.pb.hi),W-R,y(rp.pb.lo)-y(rp.pb.hi));
    g.strokeStyle='#ffc94d';g.setLineDash([5,4]);g.beginPath();g.moveTo(0,y(rp.pb.stop));g.lineTo(W-R,y(rp.pb.stop));g.stroke();g.setLineDash([]);
    g.fillStyle='#ffc94d';g.fillText('止蝕 '+rp.pb.stop.toFixed(2),4,y(rp.pb.stop)-8);
    g.fillText('買區 '+rp.pb.lo.toFixed(2)+'–'+rp.pb.hi.toFixed(2),4,y(rp.pb.hi)+9)}
  const vmax=Math.max(...k.map(b=>b.v))||1;
  k.forEach((b,i)=>{const up=b.c>=b.o,col=up?'#ff5c5c':'#3ecf6e';g.fillStyle=col;g.strokeStyle=col;
    g.beginPath();g.moveTo(X(i),y(b.h));g.lineTo(X(i),y(b.l));g.stroke();
    const t=y(Math.max(b.o,b.c)),h=Math.max(1,Math.abs(y(b.o)-y(b.c)));g.fillRect(X(i)-cw*.32,t,cw*.64,h);
    g.globalAlpha=.45;g.fillRect(X(i)-cw*.32,H-b.v/vmax*(H-vt),cw*.64,b.v/vmax*(H-vt));g.globalAlpha=1});
  const line=(arr,col,dash)=>{g.strokeStyle=col;g.setLineDash(dash||[]);g.beginPath();let on=false;
    k.forEach((_,i)=>{const v=arr[off+i];if(v==null){on=false;return}on?g.lineTo(X(i),y(v)):g.moveTo(X(i),y(v));on=true});g.stroke();g.setLineDash([])};
  line(x.ma21,'#ffc94d');line(x.ma60,'#b07cff');line(x.up,'#888',[3,3]);line(x.low,'#888',[3,3]);
  g.fillStyle='#999';g.fillText(hi.toFixed(2),W-R+3,8);g.fillText(lo.toFixed(2),W-R+3,ph-6);
  g.fillStyle='#ccc';g.fillText(k[k.length-1].c.toFixed(2),W-R+3,y(k[k.length-1].c));
  g.fillStyle='#777';g.fillText(k[0].t.slice(0,8),0,H-vt>14?vt-8:H-4);g.fillText('MA21黃 MA60紫 布林灰',W/2-60,ph+12);
}
function drawAll(){document.querySelectorAll('canvas[data-k]').forEach(c=>{const d=charts[c.dataset.k];if(d)try{drawK(c,d)}catch{}})}
let busy=false;
async function refresh(){
  if(busy)return;busy=true;$('st').textContent='更新中…';
  try{
    const codes=store.get('codes',[]),holds=store.get('holds',[]);
    const mkt=await market();
    const out=await Promise.all(codes.map(c=>stock(c,mkt,holds.includes(c)).catch(e=>({html:`<div class="c">${c}：攞唔到數據（${esc(e.message)}）</div>`,plan:`${c}：無數據`}))));
    const rank=m=>m.old?9:m.sig==='B'?0:m.tag==='強勢買入候選'?0:m.inZone&&m.risk!=='高'?1:m.tag==='風險退出'?5:m.risk==='高'?4:3;
    const ms=out.map(o=>o.meta).filter(Boolean).sort((p,q)=>rank(p)-rank(q));
    $('scan').innerHTML=ms.length?ms.map(m=>`<div>${esc(m.name)} ${m.code}：風險${m.risk}｜${m.tag}${m.inZone?'｜喺回踩區':''}${m.sig==='B'?'｜機器人買入信號':m.sig==='S'?'｜機器人賣出信號':''}</div>`).join('')+'<div class="m">排序只係整理優先次序，唔係叫你買。</div>':'無數據';
    $('stocks').innerHTML=out.map(o=>o.html).join('')||'<div class="m">未加自選股</div>';drawAll();
    $('plan').innerHTML=`<div>大盤：${mkt.state}</div>`+out.map(o=>`<div>${o.plan}</div>`).join('')+'<div class="m">高開唔追；平開睇15–30分鐘；低開檢查支持位。收市後更新先作準。</div>';
    $('st').textContent='已更新 '+now().slice(8,10)+':'+now().slice(10,12);
  }catch(e){$('st').textContent='更新失敗：'+e.message+'。唔好用畫面上嘅舊信號。';$('mkt').textContent='無數據';$('stocks').innerHTML='';$('scan').textContent='無數據';$('plan').textContent='無數據'}
  busy=false;
}
$('list').value=store.get('codes',[]).join(',');
$('go').onclick=()=>{store.set('codes',[...new Set($('list').value.split(/[,，\s]+/).map(fullCode).filter(Boolean))].slice(0,20));store.set('cap',$('cap').value.replace(/\D/g,''));store.set('rp',$('rp').value.replace(/[^\d.]/g,''));refresh()};
$('cap').value=store.get('cap','');$('rp').value=store.get('rp','');
$('stocks').onchange=e=>{const c=e.target.dataset.h;if(!c)return;const h=store.get('holds',[]).filter(x=>x!==c);if(e.target.checked)h.push(c);store.set('holds',h);refresh()};
$('exp').onclick=()=>{const rows=store.get('log',[]),a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['﻿day,time,code,tag,price,market,intraday\n'+rows.map(r=>Object.values(r).join(',')).join('\n')],{type:'text/csv'}));a.download='signals.csv';a.click()};
refresh();setInterval(()=>{if(trading()&&!document.hidden)refresh()},60000);
