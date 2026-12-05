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
if(typeof module!=='undefined')module.exports={indicators,decide,backtest,fullCode,sma,last};
