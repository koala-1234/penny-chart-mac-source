// Page check of .github/mac/smoke.sh, run 3 (PENNY_HOST_PROBE: an expression, evaluated in every chart window; at most 30 s).
// Main window: a tab goes to a window of its own and comes back when that window is closed; the alert editor opens and the main window keeps
// its size; the engine's key list. Detached window: its merge button shows, then it closes itself.
(async()=>{const o={},wait=ms=>new Promise(r=>setTimeout(r,ms)),t=async(k,f)=>{try{o[k]=await f();}catch(e){o[k]='ERR '+(e&&e.message||e);}};
while(!window.ready)await wait(50);await window.ready;
if(window.desktopWindow?.detached){await wait(1500);
 await t('merge',()=>{const r=document.querySelector('#mergeBack').getBoundingClientRect();return r.width>20&&r.height>10&&r.right<=innerWidth;});
 setTimeout(()=>document.querySelector('#pennyCaption [data-op=close]').click(),2000);return 'detached '+JSON.stringify(o);}
window.homeView?.hide();await wait(4000);const size=()=>innerWidth+'x'+innerHeight,tabs=()=>window.desktopUI.getState().tabs.length,w=()=>window.grid.active().widget;
o.before=size();
await t('tabs',async()=>{const seen=[tabs()],note=()=>{const n=tabs();if(n!==seen.at(-1))seen.push(n);};document.querySelector('#newWorkspace').click();await wait(1200);note();
 document.querySelector('#detachWorkspace').click();for(let i=0;i<130&&seen.length<4;i++){await wait(100);note();}return seen.join('>');});   // 1>2>1>2
await wait(3000);
await t('alert',async()=>{const open=window.open;let pop=null;window.open=function(){return pop=open.apply(this,arguments);};
 try{w().openAlerts();await wait(1200);const d=pop?pop.document:document,b=d.querySelector('.oac-alerts [data-action=create-alert]');b.click();await wait(1500);
  const form=!!d.querySelector('.oac-alert-editor'),r={popped:!!pop,form,main:size(),pop:pop&&pop.innerWidth+'x'+pop.innerHeight,max:pop&&await pop.__pennyWin?.('isMaximized')};
  await wait(1500);pop?.close();return r;}finally{window.open=open;}});
await t('keys',async()=>{const m=await import('./vendor/openalgo-charts.widget.mjs');return w().context.keymap.format('Mod+Z')+' '+w().context.keymap.format('Shift+Mod+Z');});
o.header=[...document.querySelectorAll('.oac-statusline')].map(l=>{const b=l.getBoundingClientRect();return [...l.children].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.top<b.bottom-2&&r.right>b.right+1;}).length;}).join();
o.bar=[...document.querySelectorAll('.oac-statusline__chg i')].every(e=>e.textContent)?'named':'no name';
o.after=size();o.same=o.before===o.after;return JSON.stringify(o);})()
