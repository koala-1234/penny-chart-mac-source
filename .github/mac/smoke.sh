#!/bin/bash
# Runs the app out of its .dmg four times (temporary profile and Keychain) and checks what a page answers.  .github/mac/smoke.sh <dmg> <out dir>
set -u
OUT="$2"; mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"; T="$(mktemp -d)"; export PENNY_USER_DATA="$T/data"; mkdir -p "$PENNY_USER_DATA"
echo "{\"root\":\"$T/data\"}" > "$PENNY_USER_DATA/history-location.json"   # the first start would ask for the folder
hdiutil attach "$1" -nobrowse -mountpoint "$T/dmg" >/dev/null || exit 1
cp -R "$T/dmg/Penny Chart.app" "$T/"; hdiutil detach "$T/dmg" >/dev/null
if [ -n "${CI:-}" ]; then   # a Keychain of its own: never on somebody's Mac
  security create-keychain -p smoke "$T/k.keychain-db"; security default-keychain -s "$T/k.keychain-db"; security unlock-keychain -p smoke "$T/k.keychain-db"
fi
read -r -d '' PROBE <<'JS'
(async()=>{const o={};const t=async(k,f)=>{try{o[k]=await f();}catch(e){o[k]='ERR '+(e&&e.message||e);}};const d=window.tossDesk;
await new Promise(r=>setTimeout(r,RUN===1?12000:4000));
o.secure=isSecureContext;o.subtle=!!(window.crypto&&crypto.subtle);o.ua=navigator.userAgent;o.size=innerWidth+'x'+innerHeight;o.canvas=document.querySelectorAll('canvas').length;
o.css=[...document.styleSheets].length;o.drag=[...document.querySelectorAll('header,div')].filter(e=>getComputedStyle(e).getPropertyValue('--penny-app-region').trim()==='drag').length;
await t('sync',()=>d.testMode);await t('keyBefore',async()=>(await d.fmpStatus()).data);
await t('keySave',async()=>(await d.fmpConfigure({apiKey:'smoke-test-key-0000'})).ok);await t('keyAfter',async()=>(await d.fmpStatus()).data);
await t('shot',async()=>{const r=await d.captureData({whole:true});return r.ok?[r.data.width,r.data.height]:r.error;});
await t('crypto',async()=>{const r=await Promise.race([d.cryptoMarkets(),new Promise(x=>setTimeout(()=>x('timeout'),9000))]);return r&&r.ok?'ok '+JSON.stringify(r.data).length:r;});
await t('identity',()=>document.querySelector('.app-mark')?.title+' / '+document.querySelector('#aboutVersion')?.textContent);
await t('module',async()=>Object.keys(await import('./symbol-tags.mjs')).length);
await t('state',()=>typeof window.desktopUI?.getState());
if(RUN===1)await t('firstRun',async()=>{const b=[...document.querySelectorAll('button')].find(e=>/저장 · 적용/.test(e.textContent)&&e.getClientRects().length);if(!b)return 'no dialog';b.click();await new Promise(r=>setTimeout(r,4000));return 'applied';});
else{window.homeView?.hide();const wait=ms=>new Promise(r=>setTimeout(r,ms)),list=()=>{const R=document.querySelector('#shortcutRows'),rows=[...R.querySelectorAll('.shortcut-row')],c=R.closest('.options-content').getBoundingClientRect();
  return {rows:rows.length,shown:rows.filter(r=>r.getBoundingClientRect().height>10).length,inView:rows.filter(r=>{const x=r.getBoundingClientRect();return x.height>10&&x.bottom>c.top&&x.top<c.bottom;}).length,popped:R.ownerDocument!==document,open:document.querySelector('#optionsDialog').open};};
 // Options > Shortcuts the way a person gets there: open, click the tab, scroll to the list; then close and open again (screens are taken meanwhile)
 await t('shortcuts',async()=>{const o={};document.querySelector('#openOptions').click();await wait(1500);document.querySelector('[data-options-tab=shortcuts]').click();await wait(1500);o.first=list();
  document.querySelector('#shortcutRows').scrollIntoView({block:'start'});await wait(1500);o.scrolled=list();
  document.querySelector('#optionsDialog').close();await wait(700);o.closed=list();document.querySelector('#openOptions').click();await wait(2000);o.again=list();
  document.querySelector('#shortcutRows').scrollIntoView({block:'start'});await wait(1200);o.againScrolled=list();document.querySelector('#optionsDialog').close();return o;});
 await t('engineKey',async()=>(await import('./vendor/openalgo-charts.mjs')).formatCombo('Mod+KeyZ'));await t('text',()=>document.querySelector('#desktopNotifications')?.parentElement?.textContent);await t('update',async()=>(await d.updateCheck()).data?.error);
 await t('compass',async()=>(await d.openCompass({page:'breadth'})).ok);await t('backtest',async()=>(await d.openBacktestLab({})).ok);await new Promise(r=>setTimeout(r,3000));}
await t('errors',async()=>JSON.stringify(await d.errorsList()).slice(0,3000));
return JSON.stringify(o);})()
JS
export PENNY_WIN_TRACE=1
ok=0
HERE="$(cd "$(dirname "$0")" && pwd)"
# "<window title> x y w h" of the app's windows, and the usable part of the screen
cat > "$T/wins.swift" <<'SW'
import Cocoa
let v = NSScreen.main!.visibleFrame, f = NSScreen.main!.frame
print("screen", Int(f.width), Int(f.height), "usable bottom", Int(f.height - v.minY), "top", Int(f.height - v.maxY))
for w in (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]) where (w["kCGWindowOwnerPID"] as! Int) == Int(CommandLine.arguments[1])! && (w["kCGWindowLayer"] as! Int) == 0 {
  let b = w["kCGWindowBounds"] as! [String: Double]; print("window", Int(b["X"]!), Int(b["Y"]!), Int(b["Width"]!), Int(b["Height"]!), w["kCGWindowName"] as? String ?? "") }
SW
swiftc -o "$T/wins" "$T/wins.swift" 2>/dev/null || echo 'no window list'
# bytes the process wrote so far: to the disk / as macOS counts them for its "disk writes" report
writes() { python3 -c "import ctypes,sys;b=(ctypes.c_uint64*80)();ctypes.CDLL('/usr/lib/libproc.dylib').proc_pid_rusage(int(sys.argv[1]),4,b);print('writes MB: disk %.1f counted %.1f'%(b[19]/1e6,b[29]/1e6))" "$1"; }
for n in 1 2 3 4; do
  export PENNY_HOST_PROBE="${PROBE//RUN/$n}"; [ $n = 3 ] && PENNY_HOST_PROBE="$(grep -v '^//' "$HERE/smoke-windows.js")"
  [ $n = 4 ] && { PENNY_HOST_PROBE="$(python3 - "$HERE" <<'PY'
import sys, json, pathlib
here = pathlib.Path(sys.argv[1]); ex = here.parent.parent / 'examples/addons'
js = '\n'.join(l for l in (here / 'smoke-home.js').read_text().split('\n') if not l.startswith('//'))
print(js.replace('RIBBON', json.dumps((ex / 'trend-ribbon.penny-addon.json').read_text())).replace('NOTE', json.dumps((ex / 'symbol-note.penny-addon.json').read_text())))
PY
)"; }
  export PENNY_HOST_LOG="$OUT/host-$n.log"; : > "$PENNY_HOST_LOG"
  "$T/Penny Chart.app/Contents/MacOS/penny-chart-rust" > "$OUT/stdout-$n.log" 2>&1 & pid=$!
  for i in $(seq 1 80); do sleep 1; [ $n != 1 ] && screencapture -x "$OUT/run$n-$i.png" 2>/dev/null; grep '\[probe\].*-> ' "$PENNY_HOST_LOG" | grep -qv detached && break; kill -0 $pid 2>/dev/null || break; done
  screencapture -x "$OUT/screen-$n.png" 2>/dev/null
  kill -0 $pid 2>/dev/null && echo "run $n: alive" || { echo "run $n: the app ended by itself"; ok=1; }
  grep '\[probe\]' "$PENNY_HOST_LOG" | cut -c1-6000; grep -i 'panic\|refused\|did not parse' "$PENNY_HOST_LOG" && ok=1
  grep -q '\[probe\].*-> Ok' "$PENNY_HOST_LOG" || ok=1
  "$T/wins" $pid; writes $pid; echo "files: $(find "$PENNY_USER_DATA" -name '*.json.gz' | wc -l) packs: $(find "$PENNY_USER_DATA" -name 'pack-*.bin' | wc -l)"
  B="$("$T/wins" $pid | awk '/usable/{u=$6} /^window/&&$3+$5>u{print}')"; [ -z "$B" ] || { echo "below the usable screen: $B"; ok=1; }
  [ $n != 3 ] || for want in 'same[^a-z]*true' '1>2>1>2' 'merge[^a-z]*true' 'form[^a-z]*true' 'Cmd.Z Cmd' 'bar[^a-z]*named'; do grep '\[probe\]' "$PENNY_HOST_LOG" | grep -q "$want" || { echo "run 3: no $want"; ok=1; }; done
  [ $n != 4 ] || for want in 'home[^a-z]*open' 'notice[^a-z]*true' 'times[^a-z]*true' 'feed[^a-z]*true' 'ribbon[^a-z]*drawn' 'panel[^a-z]*answers' 'sandbox[^a-z]*shut' 'hidden[^a-z]*true'; do grep '\[probe\]' "$PENNY_HOST_LOG" | grep -q "$want" || { echo "run 4: no $want"; ok=1; }; done
  if [ $n = 4 ]; then   # Cmd+Q asks (needs the runner's permission to press keys: only reported)
    osascript -e 'tell application "Penny Chart" to activate' -e 'delay 1' -e 'tell application "System Events" to keystroke "q" using command down' && sleep 5
    screencapture -x "$OUT/cmd-q.png"; kill -0 $pid 2>/dev/null && echo 'Cmd+Q: still running' || echo 'Cmd+Q: ended'; "$T/wins" $pid
  fi
  [ $n != 2 ] || [ "$(grep '\[probe\]' "$PENNY_HOST_LOG" | grep -oE 'shown[^0-9a-z]*[1-9]' | wc -l)" -ge 4 ] || { echo 'shortcut list is empty'; ok=1; }
  kill $pid 2>/dev/null; wait $pid 2>/dev/null; sleep 2
done
cp ~/Library/Logs/DiagnosticReports/penny-chart-rust* "$OUT/" 2>/dev/null
grep -rq 'smoke-test-key-0000' "$PENNY_USER_DATA" && { echo 'KEY IN PLAIN TEXT'; ok=1; } || echo 'no plain key on disk'
exit $ok
