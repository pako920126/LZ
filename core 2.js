// 指標與回測（純計算）
const last=a=>a[a.length-1];
const sma=(a,n)=>a.map((_,i)=>i<n-1?null:a.slice(i-n+1,i+1).reduce((s,x)=>s+x,0)/n);
const ema=(a,n)=>{let p=a[0];return a.map((x,i)=>p=i?p+(x-p)*2/(n+1):x)};
const smooth=(a,n)=>{let p;return a.map(x=>p=p===undefined?x:(x+(n-1)*p)/n)}; // 通達信 SMA(X,N,1)
function indicators(k){
  const c=k.map(b=>b.c);
  const dif=ema(c,12).map((x,i)=>x-ema(c,26)[i]),dea=ema(dif,9);
  const mid=sma(c,20);
  const sd=c.map((_,i)=>i<19?null:Math.sqrt(c.slice(i-19,i+1).reduce((s,x)=>s+(x-mid[i])**2,0)/20));
  const d=c.map((x,i)=>i?x-c[i-1]:0);
  const g=smooth(d.map(x=>Math.max(x,0)),14),t=smooth(d.map(Math.abs),14);
  const rsv=k.map((b,i)=>{const w=k.slice(Math.max(0,i-8),i+1),h=Math.max(...w.map(x=>x.h)),l=Math.min(...w.map(x=>x.l));return h>l?(b.c-l)/(h-l)*100:50});
  const K=smooth(rsv,3),D=smooth(K,3);
  const tr=k.map((b,i)=>i?Math.max(b.h-b.l,Math.abs(b.h-c[i-1]),Math.abs(b.l-c[i-1])):b.h-b.l);
  return {c,ma7:sma(c,7),ma21:sma(c,21),ma60:sma(c,60),mid,
    up:mid.map((m,i)=>m===null?null:m+2*sd[i]),low:mid.map((m,i)=>m===null?null:m-2*sd[i]),
    dif,dea,rsi:g.map((x,i)=>t[i]?x/t[i]*100:50),K,D,atr:sma(tr,14),vol20:sma(k.map(b=>b.v),20)};
}
// 判斷第 i 支K線；held 表示是否持倉
function decide(k,x,i,held){
  if(i<60)return {tag:'數據不足',why:[]};
  const c=x.c[i],why=[];
  if(c<x.ma21[i]&&x.dif[i]<x.dea[i]){return {tag:'風險退出',why:['跌破MA21','MACD偏弱']}}
  if(held&&(x.rsi[i]>75||(x.c[i-1]>x.up[i-1]&&c<=x.up[i])))return {tag:'止盈預警',why:['RSI過熱或由上軌回落']};
  if(held)return {tag:'持倉觀察',why:['未觸發退出條件']};
  const trend=c>x.ma60[i],macd=x.dif[i]>x.dea[i],vol=k[i].v>1.5*x.vol20[i-1];
  const reclaim=x.c[i-1]<x.low[i-1]&&c>x.low[i];
  const breakout=c>x.up[i]&&vol;
  if(trend)why.push('企喺MA60上');if(macd)why.push('MACD偏強');if(vol)why.push('放量');
  if(reclaim)why.push('收復布林下軌');if(breakout)why.push('放量突破上軌');
  if(trend&&macd&&(reclaim||breakout))return {tag:'強勢買入候選',why};
  return {tag:'等待確認',why};
}
const limitPct=code=>/^(sz30|sh68)/.test(code)?0.2:0.1; // ST、北交所未處理
// 收市出信號，下一日開市成交；漲停買唔入，跌停賣唔出
function backtest(k,code,cost=0.002){
  const x=indicators(k),lim=limitPct(code)-0.005,trades=[];let entry=null;
  for(let i=60;i<k.length-1;i++){
    const s=decide(k,x,i,entry!==null).tag,n=k[i+1],gap=n.o/k[i].c-1;
    if(entry===null&&s==='強勢買入候選'&&gap<lim)entry=n.o;
    else if(entry!==null&&(s==='風險退出'||s==='止盈預警')&&gap>-lim){trades.push(n.o/entry-1-cost);entry=null}
  }
  let eq=1,peak=1,dd=0;for(const r of trades){eq*=1+r;peak=Math.max(peak,eq);dd=Math.max(dd,1-eq/peak)}
  return {n:trades.length,win:trades.length?trades.filter(r=>r>0).length/trades.length:0,total:eq-1,dd,open:entry!==null};
}
function fullCode(s){s=s.trim().toLowerCase();if(/^(sh|sz)\d{6}$/.test(s))return s;if(!/^\d{6}$/.test(s))return null;return (/^[569]/.test(s)?'sh':'sz')+s}

// ===== 風險評估與買點 =====
function riskPlan(k,x,mktScore){
  const i=k.length-1;if(i<60)return null;
  const c=x.c[i],atr=x.atr[i],ma21=x.ma21[i],ma60=x.ma60[i];
  const hi60=Math.max(...k.slice(i-59).map(b=>b.h)),high20=Math.max(...k.slice(i-20,i).map(b=>b.h));
  const atrPct=atr/c,d21=(c-ma21)/ma21,dd=1-c/hi60,amt=x.vol20[i]*100*c;
  let s=0;const why=[],add=(p,t)=>{s+=p;why.push(t)};
  if(atrPct>.05)add(2,'日波幅大（ATR '+(atrPct*100).toFixed(1)+'%）');else if(atrPct>.03)add(1,'波幅偏大（ATR '+(atrPct*100).toFixed(1)+'%）');
  if(d21>.15)add(2,'離MA21太遠，追高風險');else if(d21>.08)add(1,'偏離MA21');
  if(c<ma60)add(2,'喺MA60下，趨勢偏弱');
  if(x.rsi[i]>75)add(1,'RSI過熱');
  if(dd>.25)add(1,'離60日高已回落 '+(dd*100).toFixed(0)+'%');
  if(mktScore<3)add(2,'大盤偏弱');
  if(amt<5e7)add(2,'成交額細（約 '+(amt/1e8).toFixed(2)+' 億），可能難沽');
  const level=s<=2?'低':s<=4?'中':'高';
  const pb={lo:ma21-.5*atr,hi:ma21+.5*atr,entry:ma21,stop:ma21-2*atr,valid:c>ma60&&ma21>ma60};
  const bo={entry:high20,stop:high20-2*atr};
  const where=c>=pb.lo&&c<=pb.hi?'現價喺回踩區':c>pb.hi?'現價高過回踩區 '+((c/pb.hi-1)*100).toFixed(1)+'%':'現價低過回踩區 '+((1-c/pb.lo)*100).toFixed(1)+'%';
  return {score:s,level,why,pb,bo,where,inZone:pb.valid&&c>=pb.lo&&c<=pb.hi,atr};
}
// 按風險預算計股數：每筆最多虧本金 rp，單隻最多佔本金 25%，A股100股一手
function position(cap,rp,entry,stop){
  const risk=entry-stop;if(!(cap>0&&rp>0&&risk>0))return null;
  const sh=Math.min(Math.floor(cap*rp/risk/100)*100,Math.floor(cap*.25/entry/100)*100);
  return {shares:Math.max(sh,0),cost:Math.max(sh,0)*entry,loss:Math.max(sh,0)*risk,widePct:risk/entry};
}
// 回踩買區回測：信號收市出，下日開市買；止蝕=買價-2ATR；跌穿MA21-1ATR或持滿20日→下日開市賣
function backtestPB(k,code,cost=0.002){
  const x=indicators(k),lim=limitPct(code)-0.005,tr=[];let pos=null,pend=false;
  const sig=i=>{const c=x.c[i],a=x.atr[i];return i>=60&&c>x.ma60[i]&&x.ma21[i]>x.ma60[i]&&Math.abs(c-x.ma21[i])<=.5*a};
  for(let i=61;i<k.length;i++){const b=k[i];
    if(pos&&pend&&b.o/k[i-1].c-1>-lim){tr.push(b.o/pos.e-1-cost);pos=null;pend=false}
    if(!pos&&sig(i-1)&&b.o/k[i-1].c-1<lim)pos={e:b.o,s:b.o-2*x.atr[i-1],d:0};
    if(pos){pos.d++;
      if(pos.d===1){if(b.c<=pos.s)pend=true} // T+1：買入當日唔可以止蝕賣出
      else if(!pend&&b.l<=pos.s){tr.push(Math.min(b.o,pos.s)/pos.e-1-cost);pos=null}
      if(pos&&!pend&&(b.c<x.ma21[i]-x.atr[i]||pos.d>=20))pend=true}}
  let eq=1,pk=1,dd=0;for(const r of tr){eq*=1+r;pk=Math.max(pk,eq);dd=Math.max(dd,1-eq/pk)}
  return {n:tr.length,win:tr.length?tr.filter(r=>r>0).length/tr.length:0,avg:tr.length?tr.reduce((a,b)=>a+b,0)/tr.length:0,total:eq-1,dd,open:pos!==null};
}

// ===== 智能機器人：買賣點確認、洗盤／動能判斷 =====
function botEngine(k,x,code,cost=0.002,vol=true){
  const n=k.length;if(n<70)return null;
  const hist=x.dif.map((d,i)=>2*(d-x.dea[i])),lim=limitPct(code)-.005;
  const mx=(a,s,e)=>Math.max(...a.slice(s,e)),mn=(a,s,e)=>Math.min(...a.slice(s,e));
  const sum=c=>c.reduce((s,t)=>s+(t.ok?t.p:0),0);
  // 量比＝今日成交量 ÷ 前5日平均成交量（同行情軟件定義一致）
  const vr5=i=>{const a=k.slice(i-5,i).reduce((s,t)=>s+t.v,0)/5;return a>0?k[i].v/a:1};
  const buyC=i=>{const b=k[i],touched=[1,2,3].some(d=>k[i-d].l<x.low[i-d]);
    const c=[{n:'下軌收復（近3日跌穿布林下軌，今日收返入面）',p:2,ok:touched&&b.c>x.low[i]},
      {n:'超賣回升（RSI近4日低過35，今日回升）',p:1,ok:mn(x.rsi,i-4,i)<35&&x.rsi[i]>x.rsi[i-1]},
      {n:'KDJ低位金叉（50以下）',p:1,ok:x.K[i]>x.D[i]&&x.K[i-1]<=x.D[i-1]&&x.K[i]<50},
      {n:'MACD柱連續2日收斂／轉強',p:1,ok:hist[i]>hist[i-1]&&hist[i-1]>hist[i-2]},
      {n:'放量陽線（成交量>20日均量1.2倍）',p:1,ok:b.c>b.o&&b.v>1.2*x.vol20[i-1]}];
    const pct=b.c/k[i-1].c-1,v=vr5(i),pull=mx(k.map(t=>t.h),i-20,i)/b.c-1;
    const sh={n:`縮量回調（量比${v.toFixed(2)}≤0.6，跌幅唔多或微升，較20日高回落≥5%，仍喺MA60上）`,p:0,ok:vol&&v<=.6&&pct>=-.04&&pct<=.015&&pull>=.05&&b.c>x.ma60[i]};
    c.push(sh);const score=sum(c.slice(0,5));
    return {c,score,need:4,ok:((c[0].ok||c[1].ok)&&b.c>b.o&&score>=4)||sh.ok,must:'二選一：①下軌收復／超賣回升＋今日收陽＋達4分；②縮量回調（量比≤0.6）'}};
  const sellC=i=>{const b=k[i],body=Math.abs(b.c-b.o),upS=b.h-Math.max(b.o,b.c);
    const c=[{n:'觸及布林上軌，或升到MA60受阻回落',p:2,ok:b.h>=x.up[i]*.995||(b.h>=x.ma60[i]*.99&&b.c<x.ma60[i])},
      {n:'RSI高位回落（近3日曾過65，今日回落）',p:1,ok:mx(x.rsi,i-3,i)>65&&x.rsi[i]<x.rsi[i-1]},
      {n:'KDJ高位死叉（60以上）',p:1,ok:x.K[i]<x.D[i]&&x.K[i-1]>=x.D[i-1]&&x.K[i]>60},
      {n:'MACD柱連續2日縮短',p:1,ok:hist[i]<hist[i-1]&&hist[i-1]<hist[i-2]&&hist[i-1]>0},
      {n:'長上影線，或放量陰線',p:1,ok:(upS>body&&upS>.5*x.atr[i])||(b.c<b.o&&b.v>1.2*x.vol20[i-1])},
      {n:'收市跌穿MA21',p:2,ok:b.c<x.ma21[i]&&k[i-1].c>=x.ma21[i-1]}];
    const res=mx(k.map(t=>t.h),i-8,i),v=vr5(i),hi20=mx(k.map(t=>t.h),i-20,i);
    const nv={n:`反彈突破壓力位但量比只有${v.toFixed(2)}（<1.5，突破無量）`,p:0,ok:vol&&b.c>res&&v<1.5&&hi20>=res*1.04};
    c.push(nv);const score=sum(c.slice(0,6));return {c,score,need:3,ok:score>=3||nv.ok}};
  const marks=[],tr=[];let pos=null,pend=null;
  for(let i=61;i<n;i++){const b=k[i],gap=b.o/k[i-1].c-1;
    if(pend==='B'){if(gap<lim)pos={e:b.o,bar:i,stop:b.o-2*x.atr[i-1]};pend=null}
    else if(pend==='S'&&gap>-lim){tr.push({a:pos.bar,b:i,r:b.o/pos.e-1-cost});pos=null;pend=null}
    if(pos&&!pend&&i>pos.bar){ // T+1：買入當日唔可以賣
      if(b.l<=pos.stop){tr.push({a:pos.bar,b:i,r:Math.min(b.o,pos.stop)/pos.e-1-cost});marks.push({i,type:'S',why:['觸及止蝕（買價下2倍ATR）']});pos=null;continue}
      const s=sellC(i);if(s.ok){marks.push({i,type:'S',why:s.c.filter(t=>t.ok).map(t=>t.n)});pend='S'}
    }else if(!pos&&!pend){const s=buyC(i);if(s.ok){marks.push({i,type:'B',why:s.c.filter(t=>t.ok).map(t=>t.n)});pend='B'}}
  }
  let eq=1,pk=1,dd=0;for(const t of tr){eq*=1+t.r;pk=Math.max(pk,eq);dd=Math.max(dd,1-eq/pk)}
  const stats={n:tr.length,win:tr.length?tr.filter(t=>t.r>0).length/tr.length:0,avg:tr.length?tr.reduce((a,t)=>a+t.r,0)/tr.length:0,total:eq-1,dd,hold:k[n-1].c/k[60].c-1};
  return {marks,trades:tr,stats,holding:pos!==null||pend==='S',pend,buy:buyC(n-1),sell:sellC(n-1)};
}
function judgeNow(k,x){
  const i=k.length-1;if(i<40)return null;
  const hist=x.dif.map((d,j)=>2*(d-x.dea[j])),w=k.slice(i-7),atr=x.atr[i],r5=k.slice(i-4),prev=k.slice(i-19,i-4);
  const avg=a=>a.length?a.reduce((s,b)=>s+b.v,0)/a.length:0,rng=a=>a.reduce((s,b)=>s+b.h-b.l,0)/a.length;
  const upD=w.filter(b=>b.c>=b.o),dnD=w.filter(b=>b.c<b.o),maxC1=Math.max(...r5.map(b=>b.c)),maxC0=Math.max(...prev.map(b=>b.c));
  const maxH1=Math.max(...hist.slice(i-4)),maxH0=Math.max(...hist.slice(i-19,i-4));
  const E=[['w','縮量調整（近5日均量低過20日均量9成）',avg(r5)<.9*x.vol20[i],1],
   ['w','下跌日成交量細過上漲日',dnD.length>0&&avg(dnD)<.9*avg(upD),1],
   ['w','守住支持（近5日未創新低，收市喺MA21九八折之上）',Math.min(...r5.map(b=>b.l))>=Math.min(...prev.map(b=>b.l))&&k[i].c>=x.ma21[i]*.98,1],
   ['w','近5日有2支或以上長下影線',r5.filter(b=>{const lo=Math.min(b.o,b.c)-b.l;return lo>Math.abs(b.c-b.o)&&lo>.4*atr}).length>=2,1],
   ['w','波幅收窄（近5日平均振幅<之前15日八成）',rng(r5)<.8*rng(prev),1],
   ['w','MACD柱未轉弱（今日不低於昨日）',hist[i]>=hist[i-1],1],
   ['x','放量滯漲（近5日有放量，但收市無力或長上影）',r5.some(b=>b.v>1.5*x.vol20[i]&&(Math.abs(b.c-b.o)<.4*atr||b.h-Math.max(b.o,b.c)>Math.abs(b.c-b.o))),1],
   ['x','頂背離（價格見新高但MACD柱更低）',maxC1>=maxC0*.99&&maxH1<maxH0,2],
   ['x','下跌日放量（下跌日均量>上漲日1.2倍）',upD.length>0&&avg(dnD)>1.2*avg(upD),1],
   ['x','連續2日收市喺MA21下面',k[i].c<x.ma21[i]&&k[i-1].c<x.ma21[i-1],1],
   ['x','MACD柱連續縮短',hist[i]<hist[i-1]&&hist[i-1]<hist[i-2],1],
   ['x','近5日喺MA60下面受阻（最高價摸到MA60，收市未過）',k[i].c<x.ma60[i]&&Math.max(...r5.map(b=>b.h))>=x.ma60[i]*.99,1]];
  const wash=E.filter(e=>e[0]==='w'&&e[2]).reduce((s,e)=>s+e[3],0),weak=E.filter(e=>e[0]==='x'&&e[2]).reduce((s,e)=>s+e[3],0);
  const verdict=wash>=3&&wash-weak>=2?'傾向洗盤／震盪整理':weak>=3&&weak-wash>=2?'傾向上漲動能減弱':'方向未明，等待確認';
  return {verdict,wash,weak,E,support:Math.min(...w.map(b=>b.l)),resist:Math.max(...w.map(b=>b.h)),ma60:x.ma60[i]};
}
if(typeof module!=='undefined')module.exports={botEngine,judgeNow,riskPlan,position,backtestPB,indicators,decide,backtest,fullCode,sma,last};
