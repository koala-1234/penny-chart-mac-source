// What the AI can do with alarms: list, add, change, switch on and off, delete. The same alarms as on the charts, in the account and on
// the phone; every change goes the way of a change by hand (account-sync.mjs, alarm-link.mjs), so it reaches the phone as well.
import {canon} from './account-sync-model.mjs';
const CONDITION={above:'crossingUp',below:'crossingDown',cross:'crossing'},SIDE={crossingUp:'above',greaterThan:'above',crossingDown:'below',lessThan:'below',crossing:'cross'},STATE={armed:'on',triggered:'rung',disabled:'off',expired:'expired'};
const idOf=name=>{let a=5381,b=52711;for(let i=0;i<name.length;i++){const c=name.charCodeAt(i);a=Math.imul(a,33)^c;b=Math.imul(b,31)+c|0;}return 'alarm-'+(a>>>0).toString(36)+(b>>>0).toString(36);};
const inst=(exchange,symbol)=>(String(exchange||'')+':'+symbol).toUpperCase();

export function alarmTools(resolveSymbol,page=window){
 const cells=()=>(page.grid&&!page.grid.isDestroyed?page.grid.cells():[]).filter(c=>c.widget?.alerts&&!c.widget.isDestroyed);
 // every alarm once: {id, name?, alert, place, state, copies:[{set(state), remove()}]}
 function all(){
  const sync=page.pennyAccountSync,ui=page.desktopUI,out=new Map();
  const put=(name,alert,place,state,copy)=>{const id=idOf(name),o=out.get(id)||out.set(id,{id,name:null,alert,place,state,copies:[]}).get(id);if(state==='armed')o.state=state;o.copies.push(copy);return o;};
  const one=(a,draws,where,copy,at)=>{if(!a?.scope)return;const name=a.source?.kind==='indicator'||a.source?.input?null:sync?.alertName?.(a,draws,at);put(name||where,a,a.scope,a.state,copy).name=name;};
  for(const c of cells())for(const a of c.widget.alerts.list())one(a,c.widget.draw?.drawings?.()||[],'chart|'+c.id+'|'+a.id,{set:st=>c.widget.alerts.update(a.id,{state:st,...(st==='armed'?{expiresAt:undefined}:{})}),remove:()=>c.widget.alerts.remove(a.id)},[ui?.activeId,c.id]);
  for(const t of ui?.getState().tabs||[])if(t.id!==ui.activeId&&t.mode!=='sample')for(const p of t.workspace?.panes||[])for(const a of p.chart?.alerts?.alerts||[])
   one(a,Object.values(p.chart.drawings?.drawings||[]),['tab',t.id,p.id,a.id].join('|'),{set:st=>ui.alertSpent(t.id,p.id,a.id,st),remove:()=>ui.alertsRemove(x=>x.id===a.id&&canon(x.source)===canon(a.source)&&canon(x.scope)===canon(a.scope))},[t.id,p.id]);
  const signed=sync?.status().acct.signedIn&&!sync.off().has('alerts'),fired=page.pennyTabAlerts?.fired()||{};
  for(const [k,a] of Object.entries(signed&&sync.store()?.want?.alerts||{})){const m=/^([^|:]*):([^|]+)\|/.exec(k);if(!m||!a?.source)continue;const own={set:st=>page.pennyTabAlerts?.spend(k,st!=='armed',st==='disabled'),remove(){}},held=out.get(idOf(k));
   if(held)held.copies.push(own);else put(k,a,{exchange:m[1],symbol:m[2],interval:a.interval},!fired[k]?'armed':fired[k]==='off'?'disabled':'triggered',own).name=k;}
  return [...out.values()];
 }
 const show=o=>{const s=o.alert.source,price=s.kind==='price';return {id:o.id,symbol:o.place.symbol,exchange:o.place.exchange||'',type:s.kind,...(price?{price:s.price,...(s.upperPrice!==undefined?{upperPrice:s.upperPrice}:{})}:{}),condition:SIDE[o.alert.condition]||o.alert.condition,state:STATE[o.state]||o.state,
  rings:o.alert.policy==='onTouch'?'on touch':'at the close of a '+o.place.interval+' candle',title:o.alert.title||'',...(o.alert.message?{message:o.alert.message}:{})};};
 const byId=ids=>{const have=new Map(all().map(o=>[o.id,o]));return ids.map(id=>{const o=have.get(id);if(!o)throw Error('그런 알람이 없습니다: '+id+'. get_alarms로 지금 목록을 다시 확인하세요.');return o;});};
 function placeOf(symbol){
  const q=String(symbol||'').trim(),code=q.toUpperCase();if(!q){const w=page.grid?.active()?.widget;if(!w)throw Error('차트가 없으니 종목을 지정하세요.');return {symbol:w.symbol(),exchange:w.exchange()||'',name:w.symbol()};}
  const shown=cells().map(c=>c.widget).find(w=>w.symbol().toUpperCase()===code);if(shown)return {symbol:shown.symbol(),exchange:shown.exchange()||'',name:shown.symbol()};
  if(/^KRW-[0-9A-Z]+$/.test(code))return {symbol:code,exchange:'UPBIT',name:code};if(/^[0-9A-Z]+USDT$/.test(code))return {symbol:code,exchange:'BINANCE',name:code};
  const s=resolveSymbol(q);return {symbol:s.symbol,exchange:s.exchange||'',name:s.name||s.symbol};
 }
 const number=v=>{const n=Number(v);if(!(n>0)||!Number.isFinite(n))throw Error('가격은 0보다 큰 숫자여야 합니다.');return n;};
 function make(place,alert){
  const name=page.pennyAccountSync?.setAlert?.(inst(place.exchange,place.symbol),alert);if(name)return {id:idOf(name),toPhone:true};
  const w=(cells().find(c=>c.widget.symbol()===place.symbol)||page.grid?.active())?.widget;if(!w?.alerts)throw Error('알람을 걸 차트가 없습니다.');
  const {interval,...a}=alert,made=w.alerts.add(a),now=w.alerts.update(made.id,{scope:{symbol:place.symbol,exchange:place.exchange,interval}});
  return {id:idOf(page.pennyAccountSync?.alertName?.(now,[])||'chart|'+cells().find(c=>c.widget===w)?.id+'|'+now.id),toPhone:false};
 }
 const take=list=>{const names=list.map(o=>o.name).filter(Boolean);for(const o of list)if(!o.name)for(const c of o.copies)c.remove();if(names.length){if(page.pennyAccountSync?.forget)page.pennyAccountSync.forget(names);else for(const o of list)for(const c of o.copies)c.remove();}page.desktopUI?.save?.();};
 const sideOf=c=>{if(!CONDITION[c])throw Error('condition은 above, below, cross 중 하나입니다.');return CONDITION[c];};
 return {
  async get_alarms({symbol,state}={}){const code=symbol?placeOf(symbol).symbol.toUpperCase():null,alarms=all().map(show).filter(a=>(!code||a.symbol.toUpperCase()===code)&&(!state||a.state===state));return {count:alarms.length,alarms};},
  async add_alarm({symbol,price,condition='cross',message}){
   const place=placeOf(symbol),p=number(price),side=sideOf(condition),same=all().find(o=>o.alert.source.kind==='price'&&o.alert.source.price===p&&o.alert.source.upperPrice===undefined&&SIDE[o.alert.condition]===condition&&o.place.symbol.toUpperCase()===place.symbol.toUpperCase());
   if(same){if(same.state!=='armed')for(const c of same.copies)c.set('armed');page.desktopUI?.save?.();return {added:false,alreadyThere:true,...show({...same,state:'armed'})};}
   const made=make(place,{source:{kind:'price',price:p},condition:side,policy:'onTouch',repeat:'once',cooldownSeconds:0,title:String(place.name).slice(0,60),...(message?{message:String(message).slice(0,200)}:{}),interval:'1d'});
   page.desktopUI?.save?.();return {added:true,id:made.id,symbol:place.symbol,price:p,condition,state:'on',sharedWithPhone:made.toPhone};
  },
  async update_alarm({id,enabled,price,condition,message}){
   const [o]=byId([id]),a=o.alert;if(enabled!==undefined&&typeof enabled!=='boolean')throw Error('enabled는 true 또는 false입니다.');
   if(price===undefined&&condition===undefined&&message===undefined){if(enabled===undefined)throw Error('바꿀 내용이 없습니다.');for(const c of o.copies)c.set(enabled?'armed':'disabled');page.desktopUI?.save?.();return show({...o,state:enabled?'armed':'disabled'});}
   if(a.source.kind!=='price'||a.source.upperPrice!==undefined)throw Error('가격 하나짜리 알람만 내용을 바꿀 수 있습니다. 그림·지표 알람은 켜고 끄거나 지울 수만 있습니다.');
   if(enabled===false)throw Error('내용을 바꾸면 알람이 다시 켜집니다. 끄기는 따로 요청하세요.');
   const p=price===undefined?a.source.price:number(price),side=condition===undefined?a.condition:sideOf(condition);
   const {id:_,state,scope,lastTriggeredAt,lastTriggeredTime,lastClosedTime,lastTouchedTime,expiresAt,...rest}=a;
   take([o]);const made=make(o.place,{...rest,source:{kind:'price',price:p},condition:side,...(message===undefined?{}:{message:String(message).slice(0,200)}),interval:o.place.interval});
   page.desktopUI?.save?.();return {updated:true,id:made.id,symbol:o.place.symbol,price:p,condition:SIDE[side]||side,state:'on',sharedWithPhone:made.toPhone};
  },
  async remove_alarm({ids,symbol,state,all:every=false}={}){
   let list;if(Array.isArray(ids)&&ids.length)list=byId(ids.slice(0,500).map(String));
   else if(symbol||state||every===true){const code=symbol?placeOf(symbol).symbol.toUpperCase():null;list=all().filter(o=>(!code||o.place.symbol.toUpperCase()===code)&&(!state||STATE[o.state]===state));}
   else throw Error('ids, symbol, state, all 중 하나로 지울 알람을 정하세요.');
   const removed=list.map(show);take(list);return {removed:removed.length,alarms:removed,left:all().length};
  },
 };
}
