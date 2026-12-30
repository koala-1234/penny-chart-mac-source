// Page check of .github/mac/smoke.sh, run 4: the home tab with its feed, then both example add-ons (RIBBON / NOTE are their files):
// the indicator draws, the panel page is framed and calls back. At most 30 s.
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
 await window.pennyAddons.install(NOTE);const tab=(await window.tossDesk.presentationGet()).data.customTabs.find(x=>x.addon);window.customPanels.select(tab.id);await wait(6000);
 const f=[...document.querySelectorAll('iframe.module-frame')].map(x=>x.src);return calls.length?'answers '+[...new Set(calls)].join()+' '+f:'silent '+f;});
await t('errors',async()=>JSON.stringify(await window.tossDesk.errorsList()).slice(0,1500));
return JSON.stringify(o);})()
