// node scripts/pack.cjs   -> pack/{renderer,app,tauri.pack.json}: what the app window embeds and the files installed inside the .app.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'pack'), APP = path.join(OUT, 'app');
const FILES = ['rust-host/shim.js', 'rust-host/codec.cjs', 'preload.cjs', 'backtest-lab-preload.cjs', 'vault-preload.cjs', 'history-packs.json', 'macro-world.json',
  'shelf-catalog.json', 'update-config.json', 'brokers', 'assets', 'renderer', 'LICENSE', 'LICENSING.md', 'NOTICE', 'LICENSES'];
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'renderer'), path.join(OUT, 'renderer'), { recursive: true });
for (const f of FILES) fs.cpSync(path.join(ROOT, f), path.join(APP, f), { recursive: true });
fs.cpSync(path.join(ROOT, 'assets/app.ico'), path.join(APP, 'rust-host/resources/app.ico'));
fs.writeFileSync(path.join(APP, '.penny-app'), 'Penny Chart app folder\n');
fs.writeFileSync(path.join(OUT, 'tauri.pack.json'), JSON.stringify({
  build: { frontendDist: path.join(OUT, 'renderer') },
  bundle: { active: true, targets: ['app', 'dmg'], resources: { [APP.replace(/\\/g, '/') + '/']: 'app/' }, publisher: 'Penny Chart', shortDescription: 'Penny Chart', category: 'Finance',
    macOS: { minimumSystemVersion: '13.3', signingIdentity: '-' } },   // '-' = ad-hoc signature, no Apple developer account
}, null, 2));
console.log('packed: ' + OUT);
