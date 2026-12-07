// 共用數據函數（騰訊行情；東方財富為實驗）
const $=id=>document.getElementById(id);
const ST={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const f2=v=>v==null||!isFinite(v)?'—':(+v).toFixed(2),pc=v=>v==null||!isFinite(v)?'—':(v*100).toFixed(1)+'%',pp=v=>v==null||!isFinite(v)?'—':(+v).toFixed(1)+'%';
const cls=v=>v>=0?'up':'dn',avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const nowSh=()=>new Date(Date.now()+8*36e5);
function load(url,varName,charset){return new Promise((ok,no)=>{const s=document.createElement('script');let t=setTimeout(()=>end(new Error('逾時')),10000);
  function end(e){clearTimeout(t);s.remove();const v=window[varName];e?no(e):v===undefined?no(new Error('無數據')):ok(v)}
  delete window[varName];if(charset)s.charset=charset;s.onload=()=>end();s.onerror=()=>end(new Error('連線失敗'));s.src=url;document.body.appendChild(s)})}
function loadRaw(url,charset){return new Promise((ok,no)=>{const s=document.createElement('script');const t=setTimeout(()=>end(new Error('逾時')),20000);
  function end(e){clearTimeout(t);s.remove();e?no(e):ok()}if(charset)s.charset=charset;s.onload=()=>end();s.onerror=()=>end(new Error('連線失敗'));s.src=url;document.body.appendChild(s)})}
function jsonp(url,cb='callback'){return new Promise((ok,no)=>{const fn='jp'+Date.now()+Math.floor(Math.random()*1e4),s=document.createElement('script');
  const clean=()=>{clearTimeout(t);delete window[fn];s.remove()},t=setTimeout(()=>{clean();no(new Error('逾時或唔支援回呼'))},10000);
  window[fn]=d=>{clean();ok(d)};s.onerror=()=>{clean();no(new Error('連線失敗'))};s.src=url+'&'+cb+'='+fn;document.body.appendChild(s)})}
function parseQ(code,str){const f=str.split('~');if(f.length<50||!(+f[3]>0))return null;
  return {code,name:f[1],price:+f[3],pct:+f[32],vol:+f[6],amt:+f[37],turn:+f[38],pe:+f[39],pb:+f[46],fcap:+f[44],tcap:+f[45],vr:+f[49],time:f[30]}}
async function batchQuote(codes){await loadRaw(`https://qt.gtimg.cn/q=${codes.join(',')}&_=${Date.now()}`,'gbk');const out=[];
  for(const c of codes){const v=window['v_'+c];if(v){const r=parseQ(c,v);if(r)out.push(r);try{delete window['v_'+c]}catch{window['v_'+c]=undefined}}}return out}
async function oneQuote(code){const r=await batchQuote([code]);if(!r.length)throw new Error('搵唔到呢隻股票');return r[0]}
const bars=r=>r.map(x=>({t:String(x[0]),o:+x[1],c:+x[2],h:+x[3],l:+x[4],v:+x[5]}));
async function daily(code){const v='d_'+code,r=await load(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?_var=${v}&param=${code},day,,,640,qfq`,v);const d=r.data[code];return bars(d.qfqday||d.day)}
async function oneIdx(c){const f=(await load(`https://qt.gtimg.cn/q=${c}&_=${Date.now()}`,'v_'+c,'gbk')).split('~');return {price:+f[3],pct:+f[32]}}
async function market(){const L=[['上證','sh000001'],['深成','sz399001'],['創業板','sz399006']];
  const rows=await Promise.all(L.map(async([n,c])=>{const q=await oneIdx(c),k=await daily(c),x=indicators(k);return {n,pct:q.pct,above:q.price>last(x.ma21),macd:last(x.dif)>last(x.dea)}}));
  const raw=rows.reduce((s,r)=>s+r.above+r.macd,0),w=Math.min(...rows.map(r=>r.pct)),score=w<=-3?Math.min(raw,2):w<=-1.5?Math.min(raw,4):raw;
  return {score,rows,state:score>=5?'進攻環境':score>=3?'結構性／震盪':'風險環境'}}
const toCode=s=>{s=String(s).trim().toLowerCase();if(/^(sh|sz)\d{6}$/.test(s))return s;if(!/^\d{6}$/.test(s))return null;return(/^[569]/.test(s)?'sh':'sz')+s};
function ranges(){const a=[],p=(pre,s,e)=>{for(let i=s;i<=e;i++)a.push(pre+String(i).padStart(6,'0'))};p('sh',600000,605999);p('sh',688000,689099);p('sz',1,3999);p('sz',300000,301999);return a}
async function scanAll(onProg){const codes=ranges(),B=[];for(let i=0;i<codes.length;i+=400)B.push(codes.slice(i,i+400));const N=B.length;let done=0,fail=0;const rows=[];
  const worker=async()=>{while(B.length){const b=B.shift();try{rows.push(...await batchQuote(b))}catch{fail++}done++;onProg&&onProg(done,N,rows.length)}};
  await Promise.all([worker(),worker(),worker()]);return {rows,fail,N}}
function saveU(rows){ST.set('u2',{ts:Date.now(),rows:rows.map(r=>[r.code,r.name,r.price,r.pct,r.vol,r.amt,r.turn,r.pe,r.pb,r.fcap,r.tcap,r.vr,r.time])})}
function loadU(maxAge){const u=ST.get('u2',null);if(!u||Date.now()-u.ts>maxAge)return null;return u.rows.map(a=>({code:a[0],name:a[1],price:a[2],pct:a[3],vol:a[4],amt:a[5],turn:a[6],pe:a[7],pb:a[8],fcap:a[9],tcap:a[10],vr:a[11],time:a[12]}))}
function rankPct(vals){const idx=vals.map((v,i)=>[v,i]).sort((a,b)=>a[0]-b[0]),out=Array(vals.length);idx.forEach(([_,i],r)=>out[i]=vals.length>1?r/(vals.length-1):.5);return out}
async function pool(items,n,fn){const q=[...items],out=[];await Promise.all(Array.from({length:n},async()=>{while(q.length){const it=q.shift();try{out.push(await fn(it))}catch{out.push(null)}}}));return out}
