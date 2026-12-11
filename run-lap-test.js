// AI lap test: runs each car alone (one AI car on track, the player car parked behind it),
// in a small window, and records its lap times with the LapLogger in-game app.
// Usage: node run-lap-test.js [--track ks_brands_hatch] [--layout indy] [--laps 1] car1 car2 ...
const fs = require('fs'), path = require('path'), { spawn, execSync } = require('child_process');

const AC = process.env.AC_ROOT || 'D:\\SteamLibrary\\steamapps\\common\\assettocorsa';
const CFG = path.join(require('os').homedir(), 'Documents', 'Assetto Corsa', 'cfg');
const LOG = path.join(AC, 'apps', 'python', 'LapLogger', 'laps.txt');
// The LapTestDriver Lua app presses Start and closes the game when the AI is done, only while this file exists.
const DRIVER_SWITCH = path.join(AC, 'apps', 'lua', 'LapTestDriver', 'active.txt');
const RESULTS = path.join(__dirname, 'lap-tests.json');

const args = process.argv.slice(2), opt = { track: 'ks_brands_hatch', layout: 'indy', laps: 1 }, cars = [];
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i]; else cars.push(args[i]);
}
opt.laps = +opt.laps;
if (!cars.length) { console.error('Usage: node run-lap-test.js [--track t] [--layout l] [--laps n] car1 car2 ...'); process.exit(1); }

// --- tiny INI helpers (keep section/key order) ---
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

const firstSkin = car => {
  const d = path.join(AC, 'content', 'cars', car, 'skins');
  try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)[0] || ''; } catch { return ''; }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const acsRunning = () => { try { return /acs\.exe/i.test(execSync('tasklist /FI "IMAGENAME eq acs.exe" /NH').toString()); } catch { return false; } };

// --- the two in-game apps live in ./ingame and are copied into the game only while a test runs ---
const APPS = [[path.join(__dirname, 'ingame', 'LapLogger'), path.join(AC, 'apps', 'python', 'LapLogger')],
              [path.join(__dirname, 'ingame', 'LapTestDriver'), path.join(AC, 'apps', 'lua', 'LapTestDriver')]];
const installApps = () => { for (const [src, dst] of APPS) fs.cpSync(src, dst, { recursive: true }); };
const removeApps = () => { for (const [, dst] of APPS) fs.rmSync(dst, { recursive: true, force: true }); };

// --- back up the configs this test touches; restored at the end no matter what ---
const files = ['race.ini', 'video.ini', 'python.ini'];
const backup = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(CFG, f), 'utf8')]));
const restore = () => { for (const f of files) fs.writeFileSync(path.join(CFG, f), backup[f]); try { fs.unlinkSync(DRIVER_SWITCH); } catch {} removeApps(); };
process.on('SIGINT', () => { restore(); process.exit(130); });

async function runOne(car) {
  const skin = firstSkin(car);
  // race.ini: player car (same model) parked last; the single AI car starts on pole.
  const race = parseIni(backup['race.ini']).filter(s => !/^CAR_[1-9]/.test(s.name) && !/^SESSION_[1-9]/.test(s.name));
  const r = sec(race, 'RACE');
  set(r, 'MODEL', car); set(r, 'SKIN', skin); set(r, 'MODEL_CONFIG', ''); set(r, 'TRACK', opt.track); set(r, 'CONFIG_TRACK', opt.layout);
  set(r, 'CARS', 2); set(r, 'AI_LEVEL', 100); set(r, 'RACE_LAPS', opt.laps); set(r, 'PENALTIES', 0); set(r, 'JUMP_START_PENALTY', 0);
  const c0 = sec(race, 'CAR_0'); set(c0, 'MODEL', '-'); set(c0, 'SKIN', skin); set(c0, 'SETUP', '');
  set(sec(race, 'REMOTE'), 'ACTIVE', 0); set(sec(race, 'REPLAY'), 'ACTIVE', 0); set(sec(race, 'BENCHMARK'), 'ACTIVE', 0);
  set(sec(race, 'GHOST_CAR'), 'ENABLED', 0);
  const s0 = sec(race, 'SESSION_0');
  set(s0, 'NAME', 'Lap Test'); set(s0, 'TYPE', 3); set(s0, 'LAPS', opt.laps); set(s0, 'DURATION_MINUTES', 0);
  set(s0, 'SPAWN_SET', 'START'); set(s0, 'STARTING_POSITION', 2);
  race.push({ name: 'CAR_1', keys: [['MODEL', car], ['SKIN', skin], ['SETUP', ''], ['MODEL_CONFIG', ''], ['AI_LEVEL', '100'],
    ['AI_AGGRESSION', '0'], ['DRIVER_NAME', 'Lap Test AI'], ['BALLAST', '0'], ['RESTRICTOR', '0'], ['NATION_CODE', ''], ['NATIONALITY', '']] });
  fs.writeFileSync(path.join(CFG, 'race.ini'), writeIni(race));

  // video.ini: small window so the game stays out of the way.
  const video = parseIni(backup['video.ini']); const v = sec(video, 'VIDEO');
  set(v, 'FULLSCREEN', 0); set(v, 'WIDTH', 1280); set(v, 'HEIGHT', 720);
  v.keys = v.keys.filter(([k]) => k !== '_EXT_PLACEMENT');
  fs.writeFileSync(path.join(CFG, 'video.ini'), writeIni(video));

  // python.ini: switch the LapLogger app on.
  const py = parseIni(backup['python.ini']); set(sec(py, 'LAPLOGGER'), 'ACTIVE', 1);
  fs.writeFileSync(path.join(CFG, 'python.ini'), writeIni(py));

  fs.writeFileSync(LOG, '');
  fs.writeFileSync(DRIVER_SWITCH, `laps=${opt.laps} car=1`);
  const t0 = Date.now();
  const game = spawn(path.join(AC, 'acs.exe'), [], { cwd: AC, detached: false, stdio: 'ignore' });
  console.log(`[${car}] game started (pid ${game.pid}), skin ${skin}`);

  let laps = [], started = false, timeoutMs = (90 + 240 * opt.laps) * 1000;
  while (Date.now() - t0 < timeoutMs) {
    await sleep(2000);
    const lines = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n') : [];
    started = started || lines.some(l => l.startsWith('START'));
    laps = lines.filter(l => /^LAP car=1 /.test(l)).map(l => {
      const g = k => +(l.match(new RegExp(k + '=(\\d+)')) || [])[1];
      return { lap: g('lap'), ms: g('last_ms') };
    });
    if (laps.length >= opt.laps || game.exitCode !== null) break;
  }
  // The Lua app closes the game itself; only force it if it's still open after 20 s.
  let closedBy = 'game';
  for (let i = 0; i < 20 && game.exitCode === null; i++) await sleep(1000);
  if (game.exitCode === null) { closedBy = 'script'; try { process.kill(game.pid); } catch {} }
  for (let i = 0; i < 10 && acsRunning(); i++) await sleep(1000);
  const errs = (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '').split('\n').filter(l => l.startsWith('ERR'));
  const res = { car, track: `${opt.track}/${opt.layout}`, laps, best: laps.length ? Math.min(...laps.map(x => x.ms)) : null,
    loggerStarted: started, closedBy, errors: errs.slice(0, 3), seconds: Math.round((Date.now() - t0) / 1000), at: new Date().toISOString() };
  console.log(JSON.stringify(res));
  return res;
}

(async () => {
  const all = fs.existsSync(RESULTS) ? JSON.parse(fs.readFileSync(RESULTS, 'utf8')) : [];
  installApps();
  try {
    for (const car of cars) all.push(await runOne(car));
  } finally {
    restore();
    fs.writeFileSync(RESULTS, JSON.stringify(all, null, 2));
  }
})();
