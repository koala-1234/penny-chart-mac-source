// The member's own alarm server (userData/alarm-server.json {url, key}; without that file nothing here runs). It watches the prices when
// this Mac and the phone are both asleep, sends the phone its push, and tells each device what rang or was switched on the other one.
// This Mac sends its whole list; an alarm is named by the same text (`sig`) as on the phone (account-phone.mjs there).
import {canon,drawingKey} from './account-sync-model.mjs';
const SEEN='penny.alarmLink.seen.v1',EVERY=15000;
const UP={crossingUp:'above',greaterThan:'above',crossingDown:'below',lessThan:'below',crossing:'cross'},TOUCH={crossingUp:'up',crossingDown:'down',crossing:'cross'};
const KIND={'horizontal-line':'hline','horizontal-ray':'hline','trend-line':'line',ray:'line','extended-line':'line','trend-angle':'line',rectangle:'box','price-range':'box','parallel-channel':'channel'};
const LEVELS={hline:['line'],line:['line'],box:['top','bottom'],channel:['upper','lower','middle']},PHONE={'1W':'1w','1mo':'1M'},KNOWN=new Set(['1m','5m','15m','1h','4h','1d','1w','1M']);
const CLOSES=iv=>KNOWN.has(iv)||/^\d+m$/.test(iv)&&60%parseInt(iv)===0; // bars whose close the server can tell
const placeOf=(exchange,symbol)=>{const s=String(symbol).toUpperCase(),e=String(exchange||'').toUpperCase();return {symbol:s,provider:e==='UPBIT'||/^KRW-/.test(s)?'upbit':e==='BINANCE'||/USDT$/.test(s)?'binance':'pc'};};
// one alarm in the server's words, or null when only this Mac can judge it (an indicator, a range)
export function wireOf(alert,{exchange,symbol,interval},drawing){
 const s=alert?.source,place=placeOf(exchange,symbol),chart=place.provider+':'+place.symbol,iv=PHONE[interval]||interval;
 if(!s||s.input)return null;
 const close=alert.policy==='onBarClose';if(close&&!CLOSES(iv))return null;
 const base={...place,interval:close||KNOWN.has(iv)?iv:'',...(close?{policy:'close'}:{}),...((alert.repeat||'once')==='once'?{}:{repeat:true})};
 if(s.kind==='price'){const dir=UP[alert.condition];if(!dir||!(s.price>0)||s.upperPrice!==undefined)return null;
  return {...base,sig:canon(['price',chart,s.price,dir]),title:place.symbol+' 가격 알림',label:alert.message||'',kind:'hline',level:'line',condition:{above:'up',below:'down',cross:'cross'}[dir],points:[{time:0,price:s.price}]};}
 const kind=s.kind==='drawing'&&drawing&&KIND[drawing.tool],condition=TOUCH[alert.condition];
 if(!kind||!condition||!LEVELS[kind].includes(s.level||'line')||!KNOWN.has(iv))return null;
 return {...base,sig:canon(['drawing',chart,drawing.key,s.level||'line',condition,iv]),title:place.symbol+' 그림 알림',label:alert.message||alert.title||'',kind,level:s.level||'line',condition,points:(drawing.points||[]).map(p=>({time:Number(p.time),price:Number(p.price)}))};
}
// Every alarm of this Mac once: Map sig -> {wire, on, sets:[state=>…]}. fired/spend: the account's alarms that no chart here holds (tab-alerts.mjs)
export function gather({live=[],tabs=[],account,fired={},setTab,spend,name=()=>null,drawing=(a,draws)=>{const d=draws.find(d=>d.id===a.source?.drawingId);return d&&{tool:d.tool,points:d.points,key:drawingKey(d)};}}){
 const out=new Map(),put=(wire,on,set,key)=>{if(!wire)return;let o=out.get(wire.sig);if(!o)out.set(wire.sig,o={wire,on,sets:[],names:new Set()});o.on||=on;if(wire.repeat)o.wire={...o.wire,repeat:true};o.sets.push({on,set});if(key)o.names.add(key);};
 const draw=(a,...at)=>a.source?.kind==='drawing'?drawing(a,...at):null;
 for(const c of live)for(const a of c.alerts)if(a.scope)put(wireOf(a,a.scope,draw(a,c.drawings,c.at)),a.state==='armed',st=>c.set(a.id,st),a.source&&name(a,c.drawings,c.at));
 for(const t of tabs)for(const p of t.workspace?.panes||[]){const draws=Object.values(p.chart?.drawings?.drawings||[]);
  for(const a of p.chart?.alerts?.alerts||[])if(a?.scope)put(wireOf(a,a.scope,draw(a,draws,[t.id,p.id],true)),a.state==='armed',st=>setTab(t.id,p.id,a.id,st),a.source&&name(a,draws,[t.id,p.id]));}
 for(const [k,a] of Object.entries(account?.alerts||{})){const m=/^([^|:]*):([^|]+)\|/.exec(k);if(!m||!a?.source)continue;
  const id=a.source.drawingId,d=id&&account.drawings?.[m[1]+':'+m[2]+'|'+id],wire=wireOf(a,{exchange:m[1],symbol:m[2],interval:a.interval},d&&{tool:d.tool,points:d.points,key:id});
  const set=st=>spend(k,st!=='armed',st==='disabled'),held=wire&&out.get(wire.sig);
  if(held){held.sets.push({on:!fired[k],set,own:true});held.names.add(k);}else put(wire,!fired[k],set,k);} // a chart's own copy says whether it is on
 return out;
}
// what the answer changes here: [{sig, st, item, ring}]. `now`: this Mac's list after the answer came; what the user changed meanwhile is left alone.
export function obey(answer,sent,now,seen){
 const todo=[];
 for(const [sig,h] of Object.entries(answer.alarms||{})){
  const item=now.get(sig);if(!item||!sent.has(sig)||sent.get(sig)!==item.on||item.wire.repeat&&h.st==='rung')continue; // one that repeats stays on here, and the next list switches it on again everywhere
  const st=h.st==='on'?'armed':h.st==='rung'?'triggered':'disabled',ring=h.st==='rung'&&h.by!=='mac'&&h.n>seen&&item.on&&answer.now-h.at<600000;
  if(item.sets.some(x=>x.on!==(h.st==='on'))&&(h.st!=='on'||!item.on))todo.push({sig,st,item,ring,price:h.price});
 }
 return todo;
}

// deleted on the phone: the names (account-sync.mjs) to take off here. One the user has switched since the list went out stays.
export const deleted=(answer,sent,now)=>(answer.gone||[]).flatMap(sig=>{const i=now.get(sig);return i&&sent.get(sig)===i.on?[...i.names]:[];});

export async function initAlarmLink(){
 const bridge=window.tossDesk,first=await bridge.alarmSync?.(null).catch(()=>null);if(!first?.ok||!first.data?.ready)return;
 let busy=false,again=false,last='',lastAt=0,sent=new Map(),rang=[],peer,missing=0,state={ok:false};const started=Date.now();
 const live=()=>(window.grid&&!window.grid.isDestroyed?window.grid.cells():[]).filter(c=>c.widget&&!c.widget.isDestroyed).map(({id,widget:w})=>({at:[window.desktopUI?.activeId,id],alerts:w.alerts?.list?.()||[],drawings:w.draw?.drawings?.()||[],
  set:(id,st)=>w.alerts.update(id,{state:st,...(st==='triggered'?{lastTriggeredAt:Date.now()/1000}:{})})}));
 const look=all=>{const ui=window.desktopUI,sync=window.pennyAccountSync,s=sync?.status(),signed=s?.acct.signedIn&&!sync.off().has('alerts');
  if(!ui||!window.grid||!sync||Date.now()-started<12000||signed&&!sync.store()?.want)return null; // a list that is not complete yet would delete alarms
  return gather({live:live(),tabs:(ui.getState().tabs||[]).filter(t=>t.id!==ui.activeId&&t.mode!=='sample'),account:all||signed?sync.store()?.want:null,name:sync.alertName,drawing:sync.drawOf,fired:window.pennyTabAlerts?.fired()||{},setTab:(...a)=>ui.alertSpent(...a),spend:(...a)=>window.pennyTabAlerts?.spend(...a)});};
 const wires=map=>[...map.values()].map(i=>({...i.wire,on:i.on}));
 async function round(){
  if(busy){again=true;return;}
  const map=look();if(!map)return;
  for(const i of map.values())if(i.on)for(const x of i.sets)if(x.own&&!x.on)x.set('armed'); // on the chart it is on: an old note that it rang must not switch it off later
  // an alarm that is gone is looked for once more: a chart that is just loading has none for a moment
  if([...sent.keys()].some(k=>!map.has(k))&&!missing++)return;
  missing=0;busy=true;const list=wires(map),keep=[...(look(true)||map).keys()].filter(k=>!map.has(k)),text=JSON.stringify(list),ringing=rang,seen=Number(localStorage.getItem(SEEN))||0;rang=[];
  try{
   const r=await bridge.alarmSync({src:'mac',seen,alarms:list,keep,rang:ringing});if(!r.ok)throw Error(r.error?.message);
   sent=new Map([...map].map(([k,i])=>[k,i.on]));last=text;lastAt=Date.now();
   for(const t of obey(r.data,sent,look()||map,seen)){
    for(const x of t.item.sets)if(x.on!==(t.st==='armed'))x.set(t.st);window.pennyAccountSync?.spread?.(Object.fromEntries([...t.item.names].map(k=>[k,t.st])));sent.set(t.sig,t.st==='armed');
    if(t.ring){const w=t.item.wire;void bridge.notifyAlert({provider:'alarm-server',symbol:w.symbol,interval:w.interval,alertId:t.sig,time:Math.floor(Date.now()/1000),price:t.price,title:w.title,message:w.label||undefined,fingerprint:t.sig}).catch(()=>{});}
   }
   const off=deleted(r.data,sent,look()||map);if(off.length)window.pennyAccountSync.forget(off);
   localStorage.setItem(SEEN,String(r.data.n));
   const other=r.data.changed?.phone||0;if(peer!==undefined&&other!==peer||peer===undefined&&other)for(const ms of [0,8000])setTimeout(()=>void window.pennyAccountSync?.sync(),ms); // the phone may reach the account a little later
   peer=other;state={ok:true,at:Date.now(),push:r.data.push,problem:r.data.problem};
  }catch(e){rang=[...ringing.filter(x=>Date.now()-x.at<3600000),...rang];lastAt=Date.now();state={ok:false,at:state.at,error:e?.message};console.warn('alarm server:',e?.message);}
  finally{busy=false;if(again){again=false;setTimeout(()=>void round(),300);}}
 }
 // an alarm this Mac rang itself: the phone gets its push at once
 const rings=(alert,scope,price,drawing,time)=>{
  const draw=drawing&&{tool:drawing.tool,points:drawing.points,key:drawing.key||drawingKey(drawing)},wire=wireOf(alert,scope,draw),p=placeOf(scope.exchange,scope.symbol),num=v=>Number(v).toLocaleString('en-US',{maximumSignificantDigits:8});
  rang.push({at:Date.now(),sig:wire?.sig||canon(['mac',p.provider+':'+p.symbol,scope.interval||'',alert.condition||'',alert.source||null,(alert.repeat||'once')==='once'?0:time]),title:wire?.title||p.symbol+' 알림',
   body:[wire?.label??alert.title,alert.message&&alert.message!==wire?.label?alert.message:'','지금 '+num(price)].filter(Boolean).join(' · '),price});void round();
 };
 window.pennyAlarmLink={rings,status:()=>state,round};
 setInterval(()=>{if(busy)return;const map=look();if(map&&(Date.now()-lastAt>=EVERY||JSON.stringify(wires(map))!==last&&Date.now()-lastAt>1500))void round();},2000);
}
