// Route 2 experiment: renders a 360° spin of each car in the real game (with CSP), one screenshot per angle.
// Output: spins/<car>/00.jpg … NN.jpg. Settings are restored and the in-game app removed afterwards.
// Usage: node spin-render.js [--frames 36] [--track ks_black_cat_county] [--layout layout_short] car1 car2 ...
const fs = require('fs'), path = require('path'), { spawn, execSync } = require('child_process');

const AC = process.env.AC_ROOT || 'D:\\SteamLibrary\\steamapps\\common\\assettocorsa';
const CFG = path.join(require('os').homedir(), 'Documents', 'Assetto Corsa', 'cfg');
const APP_SRC = path.join(__dirname, 'ingame', 'SpinShot'), APP_DST = path.join(AC, 'apps', 'lua', 'SpinShot');
const OUT = path.join(__dirname, 'spins'), TIMES = path.join(__dirname, 'spin-times.json');

const args = process.argv.slice(2), opt = { frames: 36, track: 'ks_black_cat_county', layout: 'layout_short', width: 1280, height: 720 }, cars = [];
for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i]; else cars.push(args[i]); }
if (!cars.length) { console.error('Usage: node spin-render.js [--frames 36] [--track t] [--layout l] car1 car2 ...'); process.exit(1); }

function parseIni(text) {
  const secs = []; let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const m = line.match(/^\[(.+)\]$/);
    if (m) { cur = { name: m[1], keys: [] }; secs.push(cur); continue; }
    const eq = line.indexOf('=');
    if (cur && eq > 0) cur.keys.push([line.slice(0, eq), line.slice(eq + 1)]);
  }
  return secs;
}
const writeIni = secs => secs.map(s => `[${s.name}]\n` + s.keys.map(([k, v]) => `${k}=${v}`).join('\n')).join('\n\n') + '\n';
function sec(secs, name) { let s = secs.find(x => x.name === name); if (!s) { s = { name, keys: [] }; secs.push(s); } return s; }
function set(s, k, v) { const e = s.keys.find(x => x[0] === k); if (e) e[1] = String(v); else s.keys.push([k, String(v)]); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const acsRunning = () => { try { return /acs\.exe/i.test(execSync('tasklist /FI "IMAGENAME eq acs.exe" /NH').toString()); } catch { return false; } };
const previewSkin = car => {
  const d = path.join(AC, 'content', 'cars', car, 'skins');
  try { const all = fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); return all.find(s => fs.existsSync(path.join(d, s, 'preview.jpg'))) || all[0] || ''; } catch { return ''; }
};

const files = ['race.ini', 'video.ini'];
const backup = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(CFG, f), 'utf8')]));
const restore = () => {
  for (const f of files) fs.writeFileSync(path.join(CFG, f), backup[f]);
  fs.rmSync(APP_DST, { recursive: true, force: true });
};
process.on('SIGINT', () => { restore(); process.exit(130); });

async function renderOne(car) {
  const skin = previewSkin(car), dir = path.join(OUT, car);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });

  const race = parseIni(backup['race.ini']).filter(s => !/^CAR_[1-9]/.test(s.name) && !/^SESSION_[1-9]/.test(s.name));
  const r = sec(race, 'RACE');
  set(r, 'MODEL', car); set(r, 'SKIN', skin); set(r, 'MODEL_CONFIG', ''); set(r, 'TRACK', opt.track); set(r, 'CONFIG_TRACK', opt.layout);
  set(r, 'CARS', 1); set(r, 'PENALTIES', 0);
  const c0 = sec(race, 'CAR_0'); set(c0, 'MODEL', '-'); set(c0, 'SKIN', skin); set(c0, 'SETUP', '');
  for (const n of ['REMOTE', 'REPLAY', 'BENCHMARK']) set(sec(race, n), 'ACTIVE', 0);
  set(sec(race, 'GHOST_CAR'), 'ENABLED', 0);
  const s0 = sec(race, 'SESSION_0');
  set(s0, 'NAME', 'Spin'); set(s0, 'TYPE', 1); set(s0, 'DURATION_MINUTES', 10); set(s0, 'SPAWN_SET', 'START'); set(s0, 'STARTING_POSITION', 1);
  fs.writeFileSync(path.join(CFG, 'race.ini'), writeIni(race));

  const video = parseIni(backup['video.ini']); const v = sec(video, 'VIDEO');
  set(v, 'FULLSCREEN', 0); set(v, 'WIDTH', opt.width); set(v, 'HEIGHT', opt.height);
  v.keys = v.keys.filter(([k]) => k !== '_EXT_PLACEMENT');
  fs.writeFileSync(path.join(CFG, 'video.ini'), writeIni(video));

  fs.writeFileSync(path.join(APP_DST, 'active.txt'), `out=${dir.replace(/\\/g, '/')}\nframes=${opt.frames}\nsettle=4\n`);
  try { fs.unlinkSync(path.join(APP_DST, 'status.txt')); } catch {}

  const t0 = Date.now();
  const game = spawn(path.join(AC, 'acs.exe'), [], { cwd: AC, stdio: 'ignore' });
  let firstShot = null, status = '';
  while (Date.now() - t0 < 240000 && game.exitCode === null) {
    await sleep(500);
    try { status = fs.readFileSync(path.join(APP_DST, 'status.txt'), 'utf8'); } catch {}
    if (!firstShot && /^shot/.test(status)) firstShot = Date.now();
  }
  let closedBy = 'game';
  if (game.exitCode === null) { closedBy = 'script (timeout)'; try { process.kill(game.pid); } catch {} }
  for (let i = 0; i < 10 && acsRunning(); i++) await sleep(1000);
  const shots = fs.readdirSync(dir).filter(f => /\.jpg$/i.test(f));
  const bytes = shots.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
  const res = { car, skin, frames: shots.length, total_s: Math.round((Date.now() - t0) / 100) / 10,
    load_s: firstShot ? Math.round((firstShot - t0) / 100) / 10 : null, MB: Math.round(bytes / 1e5) / 10, status, closedBy, at: new Date().toISOString() };
  console.log(JSON.stringify(res));
  return res;
}

(async () => {
  const all = fs.existsSync(TIMES) ? JSON.parse(fs.readFileSync(TIMES, 'utf8')) : [];
  fs.mkdirSync(OUT, { recursive: true });
  fs.cpSync(APP_SRC, APP_DST, { recursive: true });
  try { for (const car of cars) all.push(await renderOne(car)); }
  finally { restore(); fs.writeFileSync(TIMES, JSON.stringify(all, null, 2)); }
})();
