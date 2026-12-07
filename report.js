'use strict';
// 獵莊每日報告：由 GitHub Actions 運行。全市場掃描 → 規則分析 → Gemini 報告（可選）→ 復盤 → report.json
const fs=require('fs'),core=require('./core.js');
const {indicators,riskPlan,botEngine,judgeNow,last}=core;
const dec=new TextDecoder('gbk'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function http(url,o={}){const r=await fetch(url,{method:o.method,body:o.body,headers:{'User-Agent':'Mozilla/5.0',...(o.headers||{})}});
  const buf=Buffer.from(await r.arrayBuffer());if(!r.ok)throw new Error('HTTP '+r.status+' '+buf.toString('utf8').slice(0,300));return o.gbk?dec.decode(buf):buf.toString('utf8')}
const retry=async(fn,n=3)=>{let e;for(let i=0;i<n;i++){try{return await fn()}catch(x){e=x;await sleep(800*(i+1))}}throw e};
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0,median=a=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2};
const r2=v=>Math.round(v*100)/100,pc=v=>(v*100).toFixed(1)+'%';
const parseQuotes=t=>{const o={};for(const m of t.matchAll(/v_(\w+)="([^"]*)";?/g))o[m[1]]=m[2];return o};
function parseQ(code,s){const f=s.split('~');if(f.length<50||!(+f[3]>0))return null;return {code,name:f[1],price:+f[3],pct:+f[32],vol:+f[6],amt:+f[37],turn:+f[38],pe:+f[39],pb:+f[46],fcap:+f[44],tcap:+f[45],vr:+f[49],time:f[30]}}
const ranges=()=>{const a=[],p=(pre,s,e)=>{for(let i=s;i<=e;i++)a.push(pre+String(i).padStart(6,'0'))};p('sh',600000,605999);p('sh',688000,689099);p('sz',1,3999);p('sz',300000,301999);return a};
async function scanAll(){const codes=ranges(),B=[];for(let i=0;i<codes.length;i+=400)B.push(codes.slice(i,i+400));let fail=0;const rows=[];
  await Promise.all([0,1,2].map(async()=>{while(B.length){const b=B.shift();try{const q=parseQuotes(await retry(()=>http(`https://qt.gtimg.cn/q=${b.join(',')}`,{gbk:true})));for(const c of b)if(q[c]){const r=parseQ(c,q[c]);if(r)rows.push(r)}}catch{fail++}}}));return {rows,fail}}
async function daily(code){const t=await retry(()=>http(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?_var=x&param=${code},day,,,640,qfq`));
  const d=JSON.parse(t.slice(t.indexOf('=')+1)).data[code];return (d.qfqday||d.day).map(x=>({t:String(x[0]),o:+x[1],c:+x[2],h:+x[3],l:+x[4],v:+x[5]}))}
async function pool(items,n,fn){const q=[...items],out=[];await Promise.all(Array.from({length:n},async()=>{while(q.length){const it=q.shift();try{out.push(await fn(it))}catch{out.push(null)}}}));return out}
const lim=c=>/^(sz30|sh68)/.test(c)?20:10;
async function market(rows){
  const L=[['上證','sh000001'],['深成','sz399001'],['創業板','sz399006']],q=parseQuotes(await retry(()=>http(`https://qt.gtimg.cn/q=${L.map(l=>l[1]).join(',')}`,{gbk:true})));
  const idx=await Promise.all(L.map(async([n,c])=>{const f=(q[c]||'').split('~');if(!(+f[3]>0))throw new Error('指數報價缺失');const x=indicators(await daily(c));return {n,price:+f[3],pct:+f[32],above:+f[3]>last(x.ma21),macd:last(x.dif)>last(x.dea)}}));
  const raw=idx.reduce((s,r)=>s+r.above+r.macd,0),w=Math.min(...idx.map(r=>r.pct));let score=w<=-3?Math.min(raw,2):w<=-1.5?Math.min(raw,4):raw;const why=[];
  const ok=rows.filter(r=>!/ST|退/.test(r.name)),up=rows.filter(r=>r.pct>0).length,dn=rows.filter(r=>r.pct<0).length,lu=ok.filter(r=>r.pct>=lim(r.code)-.15).length,ld=ok.filter(r=>r.pct<=-(lim(r.code)-.15)).length,ar=up/((up+dn)||1);
  if(ar>.6){score++;why.push('上漲家數佔 '+pc(ar))}else if(ar<.4){score--;why.push('上漲家數只佔 '+pc(ar))}
  if(ld>=30){score--;why.push('跌停 '+ld+' 隻偏多')}if(lu>=30&&lu>=2*Math.max(ld,1)){score++;why.push('漲停 '+lu+' 隻')}
  return {state:score>=6?'進攻環境':score>=4?'結構性行情':score>=3?'震盪環境':'風險環境',score,idx,why,breadth:{n:rows.length,up,dn,lu,ld,amt:Math.round(rows.reduce((s,r)=>s+r.amt,0)/1e4),med:r2(median(rows.map(r=>r.pct)))}}}
function anomalies(rows){const ok=rows.filter(r=>!/ST|退/.test(r.name)&&r.amt>=1e4&&r.tcap>=30),s=[...ok.map(r=>r.turn)].sort((a,b)=>a-b),p97=s[Math.floor(s.length*.97)]??1e9;
  ok.forEach(r=>{let sc=0;const t=[];if(r.vr>=2.5){sc+=2;t.push('量比'+r.vr.toFixed(1))}if(r.vr>=4)sc++;if(r.turn>=p97){sc++;t.push('換手率全市場前3%')}
    if(r.pct>=5){sc++;t.push('大升')}else if(r.pct<=-5){sc++;t.push('大跌')}if(r.vr>=2.5&&r.pct>=3)t.push('放量上漲');if(r.vr>=2.5&&r.pct<=-3)t.push('放量下跌');r.as=sc;r.tags=t});
  return ok.filter(r=>r.as>=3).sort((a,b)=>b.as-a.as||b.vr-a.vr)}
const zs=(a,i,w)=>{const s=a.slice(i-w,i),m=avg(s),sd=Math.sqrt(avg(s.map(v=>(v-m)**2)))||1;return (a[i]-m)/sd};
async function analyze(row,mk){const k=await daily(row.code);if(k.length<90)return {code:row.code,name:row.name,price:row.price,pct:row.pct,note:'上市時間太短，數據唔夠'};
  const x=indicators(k),n=k.length,i=n-1,b=k[i],rp=riskPlan(k,x,mk.score),bot=botEngine(k,x,row.code),jn=judgeNow(k,x),lm=bot&&bot.marks.length?bot.marks[bot.marks.length-1]:null;
  const sim=similar(k,x);const vz=zs(k.map(v=>v.v),i,60),vr=b.v/x.vol20[i-1],rg=(b.h-b.l)/x.atr[i],gap=b.o/k[i-1].c-1,r5=b.c/k[i-5].c-1,flags=[];
  if(vz>=2)flags.push(`成交量為20日均量 ${vr.toFixed(1)} 倍`);if(rg>=2)flags.push(`振幅達ATR ${rg.toFixed(1)} 倍`);if(Math.abs(gap)>=.03)flags.push('跳空 '+pc(gap));if(Math.abs(r5)>=.15)flags.push('5日 '+pc(r5));
  return {code:row.code,name:row.name,price:row.price,pct:row.pct,pe:row.pe,pb:row.pb,tcap:row.tcap,turn:row.turn,vr:row.vr,tags:row.tags||[],flags,
    risk:rp?{level:rp.level,score:rp.score,why:rp.why,zone:rp.pb.valid?[r2(rp.pb.lo),r2(rp.pb.hi)]:null,stop:rp.pb.valid?r2(rp.pb.stop):null,inZone:rp.inZone}:null,
    bot:bot?{signal:lm&&lm.i===n-1?lm.type:null,last:lm?{type:lm.type,date:k[lm.i].t.slice(0,10),why:lm.why}:null,holding:bot.holding,stats:{n:bot.stats.n,win:r2(bot.stats.win),total:r2(bot.stats.total),hold:r2(bot.stats.hold)}}:null,
    similar:sim,now:jn?{verdict:jn.verdict,wash:jn.wash,weak:jn.weak,support:r2(jn.support),resist:r2(jn.resist)}:null}}
// ---------- 行業（東方財富，未驗證）----------
async function sectors(prevHist){const t=await retry(()=>http('https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=100&po=1&np=1&fltt=2&invt=2&fid=f3&fs=m:90+t:2&fields=f12,f14,f3,f62,f104,f105'),2);
  let d=(JSON.parse(t).data||{}).diff||[];if(!Array.isArray(d))d=Object.values(d);d=d.filter(x=>x.f14&&isFinite(+x.f3));if(d.length<10)throw new Error('行業數據太少');
  d.sort((a,b)=>b.f3-a.f3);const pk=x=>({name:x.f14,code:x.f12,pct:+x.f3,flow:x.f62==null||!isFinite(+x.f62)?null:r2(x.f62/1e8),up:x.f104,dn:x.f105});
  const top=d.slice(0,8).map(pk),bot=d.slice(-5).reverse().map(pk);
  top.forEach(x=>{let n=0;for(const h of [...prevHist].reverse()){if(h.top.includes(x.code))n++;else break}x.streak=n});
  return {top,bot,topCodes:d.slice(0,15).map(x=>x.f12)}}
// ---------- 財務（東方財富，未驗證）----------
async function fin(code){const sec=code.slice(2)+'.'+code.slice(0,2).toUpperCase();
  const j=JSON.parse(await retry(()=>http(`https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_F10_FINANCE_MAINFINADATA&columns=ALL&filter=(SECUCODE%3D%22${sec}%22)&pageNumber=1&pageSize=4&sortTypes=-1&sortColumns=REPORT_DATE&source=HSF10&client=PC`),2));
  const L=((j.result||{}).data||[])[0];if(!L)throw new Error('冇財務數據');const n=v=>v==null||v===''||!isFinite(+v)?null:r2(+v);
  const cash=n(L.MGJYXJJE)!=null&&+L.EPSJB?r2(L.MGJYXJJE/L.EPSJB):null;
  return {period:String(L.REPORT_DATE).slice(0,10),revYoY:n(L.TOTALOPERATEREVETZ),profitYoY:n(L.PARENTNETPROFITTZ),roe:n(L.ROEJQ),gross:n(L.XSMLL),debt:n(L.ZCFZL),cashRatio:cash}}
// ---------- 歷史相似場景（同一隻股票自己嘅歷史）----------
function similar(k,x){const n=k.length,i=n-1,b=k[i],ru=k[i].c/k[i-1].c-1,vrT=b.v/x.vol20[i-1]>=1.8,up=ru>=.02,dn=ru<=-.02,low=b.c<x.ma21[i];
  if(!(vrT||up||dn))return null;const got=H.map(()=>[]);
  for(let j=25;j<n-7;j++){const r=k[j].c/k[j-1].c-1,v=k[j].v/x.vol20[j-1]>=1.8,l=k[j].c<x.ma21[j];
    const m=(vrT&&v&&((up&&r>=.02)||(dn&&r<=-.02)||(!up&&!dn&&Math.abs(r)<.02)))||(!vrT&&!v&&((up&&r>=.02)||(dn&&r<=-.02)));
    if(m&&l===low)H.forEach((h,q)=>{const f=fwd(k,j,h);if(f!=null)got[q].push(f)})}
  return {desc:`${vrT?'放量':'平量'}${up?'上漲':dn?'下跌':'窄幅'}，收市${low?'喺':'高於'}MA21${low?'下':'上'}`,by:H.map((h,q)=>({h,...st(got[q])}))}}
// ---------- 復盤 ----------
const H=[1,2,3,5],fwd=(k,i,h,c=.002)=>i+1+h<k.length?k[i+1+h].o/k[i+1].o-1-c:null;
const st=a=>({n:a.length,win:a.length?r2(a.filter(v=>v>0).length/a.length):0,avg:r2(avg(a)*100),med:r2(median(a)*100)});
async function review(history){const hs=history.slice(-30),codes=[...new Set(hs.flatMap(h=>h.list.map(l=>l.code).concat((h.cand||[]).map(l=>l.code))))].slice(0,80),K={};
  await pool(codes,3,async c=>{K[c]=await daily(c)});const acc=H.map(()=>[]),bas=H.map(()=>[]);let used=0;
  hs.forEach(h=>h.list.forEach(l=>{const k=K[l.code];if(!k)return;const j=k.findIndex(b=>b.t.replace(/-/g,'').slice(0,8)===h.d);if(j<0)return;const v=H.map(q=>fwd(k,j,q));if(v[0]==null)return;used++;v.forEach((x,q)=>x!=null&&acc[q].push(x))}));
  Object.values(K).forEach(k=>{if(!k||k.length<80)return;for(let i=25;i<k.length-8;i++)H.forEach((h,q)=>{const v=fwd(k,i,h);if(v!=null)bas[q].push(v)})});
  // 前瞻實測：候選觀察名單（cand）嘅真實後續表現
  const tacc=H.map(()=>[]),days=[];
  hs.forEach(h=>{if(!h.cand)return;const items=h.cand.map(l=>{const k=K[l.code]||(null);if(!k)return {code:l.code,name:l.name,r:H.map(()=>null)};
      const j=k.findIndex(b=>b.t.replace(/-/g,'').slice(0,8)===h.d);const v=j<0?H.map(()=>null):H.map(q=>fwd(k,j,q));v.forEach((x,q)=>x!=null&&tacc[q].push(x));return {code:l.code,name:l.name,r:v.map(x=>x==null?null:r2(x*100))}});
    days.push({d:h.d,items})});
  const tr=H.map((h,q)=>({h,...st(tacc[q]),worst:tacc[q].length?r2(Math.min(...tacc[q])*100):null,base:r2(avg(bas[q])*100)}));
  return {used,total:hs.reduce((s,h)=>s+h.list.length,0),by:H.map((h,q)=>({h,sig:st(acc[q]),base:r2(avg(bas[q])*100)})),track:{days:days.reverse(),by:tr,since:days.length?days[days.length-1].d:null}}}
// ---------- Gemini ----------
async function pickModel(key){if(process.env.GEMINI_MODEL)return process.env.GEMINI_MODEL;
  const j=JSON.parse(await retry(()=>http('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',{headers:{'x-goog-api-key':key}})));
  const c=(j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')&&/gemini-[\d.]+-flash/.test(m.name)&&!/lite|image|tts|live|audio|native|exp|thinking|robotics|computer/.test(m.name))
    .map(m=>({n:m.name.replace('models/',''),v:parseFloat(m.name.match(/gemini-([\d.]+)/)[1]),p:/preview/.test(m.name)?1:0})).sort((a,b)=>b.v-a.v||a.p-b.p);
  if(!c.length)throw new Error('搵唔到可用嘅 flash 模型，可以設定 GEMINI_MODEL');return c[0].n}
async function callGemini(key,model,prompt,search){
  const body={contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:.3,maxOutputTokens:8000}};if(search)body.tools=[{google_search:{}}];
  const j=JSON.parse(await retry(()=>http(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json','x-goog-api-key':key}}),2));
  const cand=(j.candidates||[])[0];if(!cand||!cand.content)throw new Error('模型冇返回內容');
  const text=cand.content.parts.map(p=>p.text||'').join('').trim(),src=((cand.groundingMetadata||{}).groundingChunks||[]).map(c=>c.web).filter(w=>w&&/^https?:/.test(w.uri||'')).map(w=>({title:w.title||w.uri,url:w.uri}));
  if(!text)throw new Error('模型返回空白');return {text,sources:src.slice(0,12)}}
function buildPrompt(R){const slim=s=>({名稱:s.name,代碼:s.code,漲跌:s.pct,風險:s.risk&&s.risk.level,風險原因:s.risk&&s.risk.why,財務:s.fin,相似場景:s.similar,機器人:s.bot&&(s.bot.signal?'今日出現'+(s.bot.signal==='B'?'買入':'賣出')+'信號':'冇新信號'),現況:s.now&&s.now.verdict,支持:s.now&&s.now.support,壓力:s.now&&s.now.resist,異常:s.flags,標籤:s.tags});
  const data={交易日:R.tradeDate,市場:{環境:R.market.state,指數:R.market.idx.map(i=>({名:i.n,漲跌:i.pct,MA21上:i.above,MACD強:i.macd})),家數:R.market.breadth,原因:R.market.why},異常名單:R.anomalies.slice(0,10).map(slim),自選股:R.watch.map(slim),復盤:R.review,行業:R.sectors&&{領漲:R.sectors.top,領跌:R.sectors.bot},候選名單:R.candidates};
  return `你係一個謹慎嘅A股研究助手，為一位香港投資者整理每日報告。用繁體中文（可以帶少少廣東話書面語），Markdown 格式，唔好超過1500字。
嚴格規則：
1. 所有價格、百分比、家數只可以引用下面 JSON 提供嘅數字，唔好自己作數。
2. 唔好預測股價或者話會升會跌，唔好話保證盈利，唔好叫人買入或者賣出；只描述情況同要留意嘅條件。
3. 如果你用搜尋攞到新聞，要講明新聞日期同來源，區分「事實」同「推測」；搵唔到就明確話「冇搵到相關新聞」，唔好憑記憶講新聞。
4. 對異常名單同自選股，結合風險、機器人現況同洗盤／動能判斷講重點，指出邊啲證據互相矛盾。
5. 結尾加「風險提示」，講清楚呢份係規則同AI整理，可能出錯。
6. 「行業」冇數據就話冇；「財務」冇數據就話冇，唔好憑記憶講財報。「相似場景」係同一隻股票自己歷史，樣本細（n細）要明講。\n7. 「候選名單」係規則篩出嚟嘅觀察名單，逐隻講：點解入選、支持證據、反面證據、財務同新聞重點、要留意嘅失效條件（例如跌穿支持位）；唔好排名話邊隻會賺，唔好用「必升」「穩賺」等字眼。\n結構：## 市場環境 / ## 行業輪動 / ## 異常信號 / ## 候選觀察名單 / ## 自選股 / ## 新聞同來源 / ## 復盤 / ## 明日觀察重點 / ## 風險提示
數據：
${JSON.stringify(data)}`}
// ---------- 主流程 ----------
async function main(){
  const out=process.env.REPORT_OUT||'report.json',prev=fs.existsSync(out)?JSON.parse(fs.readFileSync(out,'utf8')):{};
  const R={generated:new Date().toISOString(),status:{}};
  const {rows,fail}=await scanAll();if(rows.length<500)throw new Error('全市場只攞到 '+rows.length+' 隻，今次唔更新報告');
  R.status.scan=`ok：${rows.length} 隻${fail?`，${fail} 批失敗`:''}`;
  const t=rows.reduce((m,r)=>r.time>m?r.time:m,'');R.tradeDate=t.slice(0,8);R.final=t.slice(8,12)>='1500';
  R.market=await market(rows);const an=anomalies(rows);R.anomalyCount=an.length;
  const wl=(process.env.STOCK_LIST||(fs.existsSync('stocks.txt')?fs.readFileSync('stocks.txt','utf8'):'')||'600519').split(/[,，\s]+/).map(s=>s.trim().toLowerCase()).filter(Boolean)
    .map(s=>/^(sh|sz)\d{6}$/.test(s)?s:/^\d{6}$/.test(s)?(/^[569]/.test(s)?'sh':'sz')+s:null).filter(Boolean).slice(0,20);
  const byCode=Object.fromEntries(rows.map(r=>[r.code,r]));
  R.anomalies=(await pool(an.slice(0,10),3,r=>analyze(r,R.market))).filter(Boolean);
  R.watch=(await pool(wl.filter(c=>byCode[c]),3,c=>analyze(byCode[c],R.market))).filter(Boolean);R.watchMissing=wl.filter(c=>!byCode[c]);
  // 候選觀察名單：異常 + 風險唔係高 + 冇賣出信號 + 唔係大盤風險環境以外嘅硬傷
  R.candidates=R.anomalies.filter(a=>a.risk&&a.risk.level!=='高'&&!(a.bot&&a.bot.signal==='S')&&a.pct>-5).slice(0,5).map(a=>a.code);
  try{R.sectors=await sectors(prev.sectHist||[]);R.status.sector='ok'}catch(e){R.sectors=null;R.status.sector='失敗：'+String(e.message).slice(0,100)}
  const sh=(prev.sectHist||[]).slice();if(R.final&&R.sectors&&!sh.some(h=>h.d===R.tradeDate))sh.push({d:R.tradeDate,top:R.sectors.topCodes});R.sectHist=sh.slice(-10);
  let finOk=0,finBad='';for(const c of [...new Set([...R.candidates,...R.watch.map(w=>w.code)])].slice(0,8)){try{const f=await fin(c);const t=R.anomalies.concat(R.watch).filter(s=>s.code===c);t.forEach(s=>s.fin=f);finOk++}catch(e){finBad=String(e.message).slice(0,80)}}
  R.status.fin=finOk?`ok：${finOk} 隻`:'失敗：'+(finBad||'冇候選');
  // 復盤：只記錄收市後嘅名單
  const history=(prev.history||[]).slice();
  const candList=R.candidates.map(c=>({code:c,name:(byCode[c]||{}).name||c}));
  if(R.final){const e=history.find(h=>h.d===R.tradeDate);if(!e)history.push({d:R.tradeDate,list:an.slice(0,15).map(r=>({code:r.code,name:r.name,tags:r.tags})),cand:candList});else if(!e.cand)e.cand=candList}
  R.history=history.slice(-40);try{R.review=await review(R.history);R.status.review='ok'}catch(e){R.review=null;R.status.review='失敗：'+e.message.slice(0,120)}
  const key=process.env.GEMINI_API_KEY;R.ai=null;
  if(!key)R.status.ai='未設定 GEMINI_API_KEY，只有規則報告';
  else{try{const model=await pickModel(key),prompt=buildPrompt(R);let res,search=true;
      try{res=await callGemini(key,model,prompt,true)}catch(e){search=false;R.status.aiSearchError=String(e.message).slice(0,160);res=await callGemini(key,model,prompt,false)}
      R.ai={model,search,text:res.text,sources:res.sources};R.status.ai=`ok：${model}${search?'（有搜尋）':'（冇搜尋，唔含新聞）'}`}
    catch(e){R.status.ai='失敗：'+String(e.message).slice(0,200)}}
  fs.writeFileSync(out,JSON.stringify(R));console.log(JSON.stringify(R.status));return R}
module.exports={main};
if(require.main===module)main().catch(e=>{console.error('失敗：'+e.message);process.exit(1)});
