// Alerts on the chart: a click on an alert's line or label opens a small menu to edit it, switch it off or on, or delete it.
// Lines that lie on top of each other are listed first, so the one below can be reached too.
// Also the words of the alert list for an alert whose chart is not the one on screen (vendor widget, pennyAlertReason).
import {t as l10n} from './i18n.mjs';
import {mountAlertEditor} from './vendor/openalgo-charts.widget.mjs';
import {levelOf} from './tab-alerts.mjs';
const L=(k,v)=>l10n('alertMenu.'+k,v),NEAR=10; // px: half the height of a line's label
export const alertPrice=n=>Number(n).toLocaleString('en-US',{maximumSignificantDigits:8});
// 'watched': tab-alerts.mjs compares it with a quote while its chart is away. 'chart': it needs its chart's bars.
export function awayReason(alert,reason,drawing){
 if(!/^(Instrument context differs|Switch to )/.test(reason||''))return null;
 if(alert.source?.kind==='drawing'&&!drawing)return 'other'; // another symbol's drawing: not at hand here, so nothing is claimed
 return levelOf(alert,drawing)?'watched':'chart';
}
// A point on the chart is a long fraction: keep as many decimals as the symbol's own prices have (8 digits: some sources send float noise).
export function roundLike(closes,price){
 const places=Math.max(0,...closes.filter(Number.isFinite).map(c=>Number(c.toPrecision(8)).toFixed(10).replace(/0+$/,'').split('.')[1].length));
 return closes.length?Number(price.toFixed(places)):price;
}
globalThis.pennyAlertRound=(chart,price)=>roundLike((chart.primaryBars?.()??[]).slice(-50).map(b=>b.close),price);
globalThis.pennyAlertPrice=alertPrice;
globalThis.pennyAlertReason=(alert,reason,draw)=>{const k=awayReason(alert,reason,draw?.get?.(alert.source?.drawingId));return k&&L('away.'+k);};

// the lines within NEAR of a click, the closest first. `hit`: the alert the chart found under the pointer.
export function alertsNear(lines,y,hit){
 return lines.filter(l=>Number.isFinite(l.y)&&(l.id===hit||Math.abs(l.y-y)<=NEAR)).sort((a,b)=>(b.id===hit)-(a.id===hit)||Math.abs(a.y-y)-Math.abs(b.y-y))
  .filter((l,i,all)=>all.findIndex(o=>o.id===l.id)===i);
}
function linesOf(w,pane,{x,y}={}){
 const out=[];
 for(const line of w.chart.panes()[pane]?.primitives?.()??[]){const m=/^alert:(.+):[01]$/.exec(line.options?.()?.id??'');if(m)out.push({id:m[1],y:line.screenY?.(),label:!!line.onLabel?.(x,y)});}
 return out;
}
function close(w){w.__alertMenu?.remove();w.__alertMenu=null;}
function open(w,ids,at){
 close(w);const root=w.root,doc=root.ownerDocument,menu=doc.createElement('div');menu.className='easy-alert-menu alert-menu';menu.setAttribute('role','menu');
 const item=(label,run,cls='')=>{const b=doc.createElement('button');b.type='button';b.className='easy-alert-menu__item is-plain '+cls;b.setAttribute('role','menuitem');b.textContent=label;b.onclick=e=>{e.stopPropagation();run();};menu.append(b);return b;};
 const head=text=>{const h=doc.createElement('div');h.className='easy-alert-menu__head';h.textContent=text;menu.append(h);};
 const get=id=>w.alerts.list().find(a=>a.id===id),priceOf=a=>{const s=a.source;return s.kind==='price'?[s.price,s.upperPrice].filter(Number.isFinite).map(alertPrice).join(' ~ '):'';};
 const name=a=>[a.title,priceOf(a)].filter(Boolean).join(' · ');
 const show=id=>{
  const a=get(id);if(!a)return close(w);menu.replaceChildren();head(name(a));
  item(L('edit'),()=>{close(w);mountAlertEditor(w.context,undefined,{alertId:id});});
  item(a.state==='armed'?L('off'):L('on'),()=>{close(w);if(a.state==='armed')w.alerts.disable(id);else w.alerts.update(id,{state:'armed',expiresAt:undefined});});
  item(L('delete'),()=>{close(w);w.alerts.remove(id);},'is-danger');
  if(a.state==='armed'&&a.source.kind==='price'){const n=doc.createElement('p');n.className='easy-alert-menu__note';n.textContent=L('drag');menu.append(n);}
 };
 if(ids.length>1){head(L('pick',{count:ids.length}));for(const id of ids){const a=get(id);if(a)item(name(a)+(a.state==='armed'?'':' · '+L('state.'+a.state)),()=>{show(id);place();menu.querySelector('button')?.focus();});}}
 else show(ids[0]);
 root.append(menu);w.__alertMenu=menu;
 const place=()=>{const r=root.getBoundingClientRect();menu.style.left=Math.max(4,Math.min(r.width-menu.offsetWidth-4,at.x-r.left+6))+'px';menu.style.top=Math.max(4,Math.min(r.height-menu.offsetHeight-4,at.y-r.top+6))+'px';};
 place();
 const away=e=>{if(menu.isConnected&&menu.contains(e.target))return;doc.removeEventListener('pointerdown',away,true);if(w.__alertMenu===menu)close(w);};
 doc.addEventListener('pointerdown',away,true);
 // on the window: the app's own shortcuts take Escape at the document, before the menu would see it
 const win=doc.defaultView,esc=e=>{if(!menu.isConnected)return win.removeEventListener('keydown',esc,true);if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close(w);}};
 win.addEventListener('keydown',esc,true);
 menu.querySelector('button')?.focus();
}
export function attachAlertMenu(w){
 if(!w?.alerts||!w.chart||!w.root||w.__alertMenuOn)return;w.__alertMenuOn=true;
 let at={x:0,y:0},drawing=false;
 // read at the press: the tool is already put away when the click arrives
 w.root.addEventListener('pointerdown',()=>{drawing=!!w.draw?.activeTool?.();},true);
 w.root.addEventListener('pointerup',e=>{at={x:e.clientX,y:e.clientY};},true);
 w.chart.on('click',e=>{
  if(!e?.point||e.viaDrag||drawing)return;
  // A drawing's alert lies on the drawing, which has to stay free to be picked and moved: there only the label opens the menu.
  const lines=linesOf(w,e.paneIndex,e.point),hit=/^alert:(.+):[01]$/.exec(e.id||'')?.[1]??lines.find(l=>l.label)?.id;if(!hit)return;
  const ids=alertsNear(lines,e.point.y,hit).map(l=>l.id);
  open(w,ids.length?ids:[hit],at);
 });
 for(const ev of ['symbol','interval'])w.on?.(ev,()=>close(w));
}
