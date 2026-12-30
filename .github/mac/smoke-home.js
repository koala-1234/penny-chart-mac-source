// Page check of .github/mac/smoke.sh, run 4: the home tab with its feed, then both example add-ons (RIBBON / NOTE are their files):
// the indicator draws, the panel page is framed and calls back; a third add-on tries to leave its sandbox. At most 30 s.
(async()=>{const o={},wait=ms=>new Promise(r=>setTimeout(r,ms)),t=async(k,f)=>{try{o[k]=await f();}catch(e){o[k]='ERR '+(e&&e.message||e);}};
while(!window.ready)await wait(50);await window.ready;const H=window.homeView,root=document.querySelector('#homeView');
await t('home',async()=>{const first=H.open;H.show();for(let i=0;i<60&&(!H.data||H.loading);i++)await wait(100);await wait(3500);return H.open?'open at start '+first:'closed';});
o.feed=!!H.data?.setups;o.notice=(root.querySelector('.home-notice')?.textContent.length||0)>40;o.times=/\d\d:\d\d/.test(root.querySelector('.home-times')?.textContent||'');
o.views=[...root.querySelectorAll('.home-views .home-chip')].map(b=>b.textContent);o.cards=root.querySelectorAll('.home-card').length;o.stars=root.querySelectorAll('.home-star').length;
o.charts=root.querySelectorAll('.home-card svg,.home-card canvas').length;o.wide=root.scrollWidth<=root.clientWidth+1;
await t('short',async()=>{const b=root.querySelector('[data-key="side-true"]');if(!b)return 'none';b.click();await wait(700);const n=root.querySelectorAll('.home-card').length;root.querySelector('[data-key="side-false"]').click();return n;});
H.hide();o.hidden=root.hidden;
await t('ribbon',async()=>{await window.pennyAddons.install(RIBBON);const c=window.grid.active().widget.chart;c.addIndicator('addon-trend-ribbon--ribbon',{});await wait(1200);return c.indicators().some(i=>JSON.stringify(i.indicatorId||i.id||i).includes('trend-ribbon'))?'drawn':'missing';});
await t('panel',async()=>{let calls=[];addEventListener('message',e=>{if(e.data?.penny===1)calls.push(e.data.method||(e.data.pong?'pong':'other'));});
 await window.pennyAddons.install(NOTE);const tab=(await window.tossDesk.presentationGet()).data.customTabs.find(x=>x.addon);window.customPanels.select(tab.id);for(let i=0;i<60&&!calls.some(c=>/storage|candles/.test(c));i++)await wait(100);
 const f=[...document.querySelectorAll('iframe.module-frame')].map(x=>x.src);return calls.length?'answers '+[...new Set(calls)].join()+' '+f:'silent '+f;});
// an add-on page that tries to get out: no app bridge, no app page, no storage, no network, no moving the window, no call without its permission
await t('sandbox',async()=>{const js=`(async()=>{const r={};const no=async(k,f)=>{try{r[k]=await f()?'OPEN':'closed';}catch(e){r[k]='closed';}};
 await no('tauri',()=>!!(window.__TAURI_INTERNALS__&&window.__TAURI_INTERNALS__.invoke));await no('bridge',()=>!!(window.tossDesk||window.__PENNY__));
 await no('parent',()=>!!parent.document.body);await no('storage',()=>!!localStorage);await no('net',()=>fetch('https://example.com/',{mode:'no-cors'}).then(()=>true));
 await no('sync',()=>{const x=new XMLHttpRequest();x.open('POST','pennysync://localhost/x',false);x.send('');return true;});
 await no('permission',()=>penny.quotes(['NVDA']).then(()=>true));await no('popup',()=>!!window.open('https://example.com/'));
 try{top.location.href='penny-addon://jail.localhost/main';}catch(e){}
 setTimeout(()=>parent.postMessage({penny:1,id:9999,method:'toast',args:{text:'jail '+JSON.stringify(r)}},'*'),1500);})()`;
 let said='';addEventListener('message',e=>{const x=e.data?.args?.text;if(typeof x==='string'&&x.startsWith('jail '))said=x.slice(5);});
 await window.pennyAddons.install(JSON.stringify({format:'penny-addon/1',manifest:{id:'jail',name:'jail',version:'1.0.0',permissions:[]},panels:[{id:'main',title:'jail',html:'<script>'+js+'</'+'script>'}]}));
 const tab=(await window.tossDesk.presentationGet()).data.customTabs.find(x=>x.addon==='jail.main');window.customPanels.select(tab.id);for(let i=0;i<60&&!said;i++)await wait(100);
 await window.pennyAddons.remove('jail');const n=Object.keys(JSON.parse(said||'{}')).length;return (n===8&&!said.includes('OPEN')&&location.protocol==='tauri:'?'shut ':'LEAK ')+said;});
await t('errors',async()=>JSON.stringify(await window.tossDesk.errorsList()).slice(0,1500));
return JSON.stringify(o);})()
