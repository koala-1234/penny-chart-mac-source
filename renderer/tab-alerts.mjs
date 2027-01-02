// Alerts of charts that are not on screen. The engine checks an alert only on a live chart that shows its symbol and interval, so
// the alerts of the other tabs, and the ones the account brought from the phone or another PC, stayed silent. Every 15 s this
// compares them with a quote, by the engine's own rules, and rings the same desktop notice.
// Covered: price alerts, and alerts on horizontal lines and boxes. A sloped line, a channel or an indicator needs its chart's bars.
const EVERY=15000,FIRED='penny.tabAlerts.fired.v1';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const FLAT=new Set(['horizontal-line','horizontal-ray']),BOX=new Set(['rectangle','price-range']);
const coin=s=>s.startsWith('KRW-')||s.endsWith('USDT');

// the price (or range) an alert watches, or null when it cannot be told without the chart
export function levelOf(alert,drawing){
 const s=alert?.source;if(!s||s.input)return null;
 if(s.kind==='price')return finite(s.price)?{price:s.price,upper:s.upperPrice}:null;
 if(s.kind!=='drawing'||!drawing)return null;
 const [a,b]=drawing.points||[];
 if(FLAT.has(drawing.tool))return finite(a?.price)?{price:a.price}:null;
 if(!BOX.has(drawing.tool)||!finite(a?.price)||!finite(b?.price))return null;
 const lo=Math.min(a.price,b.price),hi=Math.max(a.price,b.price),level=s.level||'band';
 return level==='top'?{price:hi}:level==='bottom'?{price:lo}:level==='band'?{price:lo,upper:hi}:null;
}
// the engine's two rules: a finished bar's close against the one before it, and a price that moved from `from` to `to`
export function closed(condition,before,close,{price,upper}){
 if(!finite(close))return false;
 if(condition==='greaterThan')return close>price;if(condition==='lessThan')return close<price;
 if(!finite(before))return false;
 const up=before<=price&&close>price,down=before>=price&&close<price;
 if(condition==='crossing')return up||down;if(condition==='crossingUp')return up;if(condition==='crossingDown')return down;
 if(!finite(upper))return false;
 const was=before>=price&&before<=upper,is=close>=price&&close<=upper;
 return condition==='enteringRange'?!was&&is:condition==='leavingRange'?was&&!is:false;
}
export function touched(condition,from,to,{price,upper}){
 if(!finite(from)||!finite(to))return false;
 const lo=Math.min(from,to),hi=Math.max(from,to),up=from<=price&&hi>price,down=from>=price&&lo<price;
 switch(condition){
  case 'crossing':return up||down;case 'crossingUp':return up;case 'crossingDown':return down;
  case 'greaterThan':return hi>price;case 'lessThan':return lo<price;
  case 'enteringRange':return finite(upper)&&(from<price&&hi>=price||from>upper&&lo<=upper);
  case 'leavingRange':return finite(upper)&&from>=price&&from<=upper&&(lo<price||hi>upper);
 }
 return false;
}
// one quote for one alert. `st` is what was seen before ({} at first) and is changed; `bar` names the bar the quote belongs to.
// The first quote only sets the start, so an alert never rings for a move that happened before it was watched.
export function judge(alert,level,st,price,bar){
 const first=st.price===undefined,from=st.price,turned=!first&&bar!==st.bar;let hit=false;
 if(alert.policy==='onTouch')hit=!first&&st.rang!==bar&&touched(alert.condition,from,price,level);
 else if(turned){hit=closed(alert.condition,st.before,from,level);st.before=from;}
 if(first)st.before=price;
 st.price=price;st.bar=bar;if(hit)st.rang=bar;
 return hit;
}

const withKey=(d,key)=>d&&{tool:d.tool,points:d.points,key};
// every armed alert that no chart on screen is checking: [{key, symbol, exchange, interval, alert, level, done()}]
// The same alert can be held by two tabs and by the account: it is watched once, and done() spends every copy.
export function collect({tabs=[],live=[],account,fired={},markTab,drawing=(a,draws)=>draws.find(d=>d.id===a.source?.drawingId)}){
 const draw=(a,...at)=>a.source?.kind==='drawing'?drawing(a,...at):null;
 const out=[],byKey=new Map(),rung=new Set();
 const push=(key,scope,alert,drawing,provider,done,checked)=>{
  const level=levelOf(alert,drawing),symbol=String(scope.symbol).toUpperCase(),exchange=String(scope.exchange||'').toUpperCase();if(!level)return;
  const same=[exchange,symbol,scope.interval,alert.condition,alert.policy,level.price,level.upper??''].join('|');
  if(alert.state&&alert.state!=='armed'){rung.add(same);return;}
  const old=byKey.get(same);if(old){old.dones.push(done);return;}
  if(provider==='account'&&rung.has(same)){done();return;} // its copy on a chart here has rung
  const item={key,symbol,exchange,interval:scope.interval,provider,alert,level,drawing,dones:[done],done(){for(const f of this.dones)f();}};
  byKey.set(same,item);if(!checked)out.push(item);
 };
 for(const c of live)for(const a of c.alerts)if(a.scope){
  const s=a.scope,checked=s.interval===c.interval&&s.symbol===c.symbol&&(s.exchange||'')===(c.exchange||''); // the engine's part
  push('live|'+c.id+'|'+a.id,s,a,draw(a,c.drawings,c.at),c.provider,()=>c.spent(a.id),checked);
 }
 for(const t of tabs)for(const p of t.workspace?.panes||[]){
  const list=p.chart?.alerts?.alerts;if(!Array.isArray(list))continue;
  const draws=Object.values(p.chart?.drawings?.drawings||[]);
  for(const a of list)if(a?.scope)push(['tab',t.id,p.id,a.id].join('|'),a.scope,a,draw(a,draws,[t.id,p.id],true),t.mode,()=>markTab(t.id,p.id,a.id));
 }
 // "EXCHANGE:SYMBOL|interval|condition|source" -> the alert, as account-sync.mjs keeps it
 for(const [k,a] of Object.entries(account?.alerts||{})){
  const m=/^([^|:]*):([^|]+)\|/.exec(k);if(!m||!a?.source||fired[k])continue;
  push('acct|'+k,{exchange:m[1],symbol:m[2],interval:a.interval},a,a.source.kind==='drawing'?withKey(account.drawings?.[m[1]+':'+m[2]+'|'+a.source.drawingId],a.source.drawingId):null,'account',()=>{fired[k]=Date.now();});
 }
 return out;
}

const DAY=86400;
export function coinBar(time,interval,seconds){
 if(interval==='1M'||interval==='1mo'){const d=new Date(time*1000);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/1000;}
 if(interval==='1W')return Math.floor((time/DAY+3)/7)*7*DAY-3*DAY; // weeks start on Monday
 return Math.floor(time/seconds)*seconds;
}

export async function initTabAlerts(){
 const [{call,bucketTime},{resolveInterval}]=await Promise.all([import('./toss-feed.mjs'),import('./vendor/openalgo-charts.mjs')]);
 const bridge=window.tossDesk,seen=new Map();let busy=false,fired={};
 try{fired=JSON.parse(localStorage.getItem(FIRED)||'{}')||{};}catch{}
 window.pennyTabAlerts={fired:()=>fired,spend:(k,on,off)=>{if(on)fired[k]=off?'off':Date.now();else delete fired[k];localStorage.setItem(FIRED,JSON.stringify(fired));}};
 // null: a bar length this app does not know (a custom one of another device); only that alert is left out
 const barOf=(i,now)=>{const iv=i.interval==='1mo'?'1M':i.interval;try{return !coin(i.symbol)?bucketTime(now,iv,i.symbol):coinBar(now,iv,iv==='1M'?0:resolveInterval(iv).bucketing.seconds);}catch{return null;}};
 const liveCells=()=>(window.grid&&!window.grid.isDestroyed?window.grid.cells():[]).filter(c=>c.widget&&!c.widget.isDestroyed).map(c=>{const w=c.widget;return {id:c.id,at:[window.desktopUI?.activeId,c.id],exchange:w.exchange(),symbol:w.symbol(),interval:w.interval(),provider:document.querySelector('#mode')?.value||'',alerts:w.alerts?.list?.()||[],drawings:w.draw?.drawings?.()||[],spent:id=>w.alerts.update(id,{state:'triggered',lastTriggeredAt:Date.now()/1000})};});
 async function prices(items){
  const out=new Map(),want=f=>[...new Set(items.filter(f).map(i=>i.symbol))],macro=i=>i.exchange==='MACRO',put=(s,p)=>{p=Number(p);if(p>0)out.set(String(s).toUpperCase(),p);};
  const parts=(list,n,ask)=>Array.from({length:Math.ceil(list.length/n)},(_,i)=>ask(list.slice(i*n,i*n+n))); // one call answers for `n` at most
  const stocks=want(i=>!macro(i)&&!coin(i.symbol)),live=stocks.length&&await call('getSettings').then(s=>!s.mockMode,()=>false);
  await Promise.all([
   ...parts(want(i=>!macro(i)&&coin(i.symbol)),50,symbols=>bridge.cryptoQuotes({symbols}).then(r=>{for(const q of r?.data||[])put(q.symbol,q.lastPrice);})),
   ...parts(live?stocks:[],50,symbols=>call('getQuotes',{symbols}).then(r=>{for(const q of r||[])put(q.symbol,q.lastPrice);})),
   ...parts(want(macro),20,ids=>bridge.widgetQuotes(ids).then(r=>{for(const q of r?.data||[])put(q.id,q.price);})),
  ].map(p=>p.catch(()=>{}))); // one source that is down does not stop the others
  return out;
 }
 async function tick(){
  if(busy)return;busy=true;
  try{
   const ui=window.desktopUI,sync=window.pennyAccountSync,store=sync?.status().acct.signedIn&&!sync.off().has('alerts')?sync.store()?.want:null;
   for(const k of Object.keys(fired))if(store&&!Object.hasOwn(store.alerts||{},k))delete fired[k]; // removed, so it may be set again
   const items=collect({tabs:(ui?.getState().tabs||[]).filter(t=>t.id!==ui.activeId&&t.mode!=='sample'),live:liveCells(),account:store,fired,drawing:sync?.drawOf,markTab:(...a)=>ui.alertSpent(...a)});
   for(const k of seen.keys())if(!items.some(i=>i.key===k))seen.delete(k);
   if(!items.length)return;
   const now=Date.now()/1000,quotes=await prices(items);
   for(const i of items){
    const price=quotes.get(i.symbol);if(!price||i.alert.expiresAt&&now>=i.alert.expiresAt)continue;
    const bar=barOf(i,now);if(!Number.isFinite(bar))continue;
    const st=seen.get(i.key)||{};seen.set(i.key,st);
    if(!judge(i.alert,i.level,st,price,bar)||st.at&&now-st.at<(i.alert.cooldownSeconds||0))continue;
    st.at=now;if((i.alert.repeat||'once')==='once')i.done();
    window.pennyAlarmLink?.rings(i.alert,{exchange:i.exchange,symbol:i.symbol,interval:i.interval},price,i.drawing,now);
    void bridge.notifyAlert({provider:i.provider,symbol:i.symbol,interval:i.interval,alertId:i.key,time:Math.floor(now),price,title:i.alert.title,message:i.alert.message,fingerprint:JSON.stringify([i.alert.source,i.alert.condition])}).catch(()=>{});
   }
   if(!window.desktopWindow?.detached)localStorage.setItem(FIRED,JSON.stringify(fired));
  }catch(e){console.warn('tab alerts:',e?.message);}finally{busy=false;}
 }
 setInterval(()=>void tick(),EVERY);
 // a chart that has just left the screen gets its first quote at once, or a move in the seconds before the next round would be missed
 let view;setInterval(()=>{const now=[window.desktopUI?.activeId,...liveCells().map(c=>[c.id,c.exchange,c.symbol,c.interval].join())].join('|');if(busy||now===view)return;view=now;void tick();},1000);
}
