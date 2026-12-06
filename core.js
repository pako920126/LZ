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
if(typeof module!=='undefined')module.exports={riskPlan,position,backtestPB,indicators,decide,backtest,fullCode,sma,last};
