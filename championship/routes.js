// Championship section of the Lap Matcher: multi-round Assetto Corsa championships.
// Served under /champ/ by ../server.js.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const content = require('./lib/content');
const raceini = require('./lib/raceini');
const champLib = require('./lib/champ');
const names = require('./lib/names');

const DOCS = process.env.ACC_DOCS || path.join(os.homedir(), 'Documents', 'Assetto Corsa');
const DATA = process.env.ACC_DATA || path.join(DOCS, 'ac-championship');
const CHAMPS = path.join(DATA, 'championships');
const CONFIG_FILE = path.join(DATA, 'config.json');
fs.mkdirSync(CHAMPS, { recursive: true });

function loadConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (e) { /* defaults */ }
  if (!c.acRoot) c.acRoot = path.resolve(process.env.AC_ROOT || 'D:/SteamLibrary/steamapps/common/assettocorsa');
  return c;
}
const config = loadConfig();
const RACE_INI = path.join(DOCS, 'cfg', 'race.ini');
const RACE_OUT = process.env.ACC_RACE_OUT || path.join(DOCS, 'out', 'race_out.json');

let contentCache = null;
function getContent(force) {
  if (!contentCache || force) contentCache = content.loadContent(config.acRoot, path.join(DATA, 'content-cache.json'), force);
  return contentCache;
}

// ---- championship storage ----
const safeId = (s) => /^[a-z0-9-]+$/i.test(s || '');
function champFile(id) { if (!safeId(id)) throw httpErr(400, 'Bad id'); return path.join(CHAMPS, id + '.json'); }
function loadChamp(id) {
  const f = champFile(id);
  if (!fs.existsSync(f)) throw httpErr(404, 'Championship not found');
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}
function saveChamp(c) {
  c.updated = new Date().toISOString();
  const f = champFile(c.id);
  fs.writeFileSync(f + '.tmp', JSON.stringify(c, null, 2));
  fs.renameSync(f + '.tmp', f);
}
function listChamps() {
  return fs.readdirSync(CHAMPS).filter(f => f.endsWith('.json')).map(f => {
    try {
      const c = JSON.parse(fs.readFileSync(path.join(CHAMPS, f), 'utf8'));
      const st = champLib.standings(c);
      const done = c.rounds.filter(r => r.result).length;
      return { id: c.id, name: c.name, created: c.created, updated: c.updated, rounds: c.rounds.length, done,
        leader: done ? st[0].name : null, player: st.find(s => s.id === c.entrants[0].id) };
    } catch (e) { return null; }
  }).filter(Boolean).sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
}
function champView(c) {
  return Object.assign({}, c, { standings: champLib.standings(c), maxRemaining: champLib.maxRemaining(c) });
}

function httpErr(code, msg) { const e = new Error(msg); e.code = code; return e; }

function validateChamp(c) {
  if (!c.name || !String(c.name).trim()) throw httpErr(400, 'Give the championship a name.');
  if (!Array.isArray(c.rounds) || !c.rounds.length) throw httpErr(400, 'Add at least one track.');
  if (!Array.isArray(c.entrants) || c.entrants.length < 2) throw httpErr(400, 'Add at least one AI driver.');
  if (!c.rules || !Array.isArray(c.rules.points) || !c.rules.points.length) throw httpErr(400, 'Set the points.');
  for (const r of c.rounds) {
    if (!r.track) throw httpErr(400, 'A round has no track.');
    r.laps = Math.max(1, Math.min(500, parseInt(r.laps, 10) || 5));
  }
  for (const e of c.entrants) {
    if (!e.car || !e.skin) throw httpErr(400, 'Driver ' + (e.name || '?') + ' has no car or skin.');
    e.aiLevel = Math.max(40, Math.min(100, Number(e.aiLevel) || 90));
    e.aiAggression = Math.max(0, Math.min(100, Number(e.aiAggression) || 50));
  }
  c.rules.points = c.rules.points.map(n => Math.max(0, Number(n) || 0));
}

// ---- race launching ----
let race = null; // { champId, round, started, pid, state: 'running'|'finished', message }

function isAcRunning() {
  return new Promise(res => execFile('tasklist', ['/FI', 'IMAGENAME eq acs.exe', '/NH'], (err, out) => res(!err && /acs\.exe/i.test(out))));
}
function isSteamRunning() {
  return new Promise(res => execFile('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH'], (err, out) => res(!err && /steam\.exe/i.test(out))));
}

function trackOf(round) {
  const t = getContent().tracks.find(x => x.id === round.track && x.layout === (round.layout || ''));
  return t || null;
}

function writeRaceIni(c, roundIdx) {
  let template = null;
  try { template = raceini.parseIni(fs.readFileSync(RACE_INI, 'latin1')); } catch (e) { /* new file */ }
  const backup = path.join(DATA, 'race.ini.before-ac-championship');
  if (!fs.existsSync(backup) && fs.existsSync(RACE_INI)) fs.copyFileSync(RACE_INI, backup);
  const round = c.rounds[roundIdx];
  const txt = raceini.buildRaceIni(template, c, round, trackOf(round), c.entrants[0].name);
  fs.writeFileSync(RACE_INI, txt, 'latin1');
  return txt;
}

// Reads race_out.json and stores the result (complete) or a pending one (unfinished).
function importResult(c, roundIdx, opts) {
  opts = opts || {};
  if (!fs.existsSync(RACE_OUT)) throw httpErr(404, 'No results file found (' + RACE_OUT + ').');
  const st = fs.statSync(RACE_OUT);
  if (opts.since && st.mtimeMs < opts.since - 2000) throw Object.assign(httpErr(409, 'AC closed without saving results (it may have stopped while loading, for example if the VR headset or Steam was not ready). Nothing was scored. Press Start race to try again.'), { noRace: true });
  const out = JSON.parse(fs.readFileSync(RACE_OUT, 'utf8').replace(/^\uFEFF/, ''));
  const round = c.rounds[roundIdx];
  if (out.track && out.track !== round.track) throw httpErr(409, 'The last results are from ' + out.track + ', not ' + round.track + '.');
  const parsed = champLib.parseRaceOut(out, c.entrants.length);
  if (parsed.rows.length !== c.entrants.length) throw httpErr(409, 'The last results have ' + parsed.rows.length + ' cars; this championship has ' + c.entrants.length + '.');
  const scored = champLib.scoreRound(c, parsed);
  scored.imported = new Date().toISOString();
  scored.fileTime = new Date(st.mtimeMs).toISOString();
  if (scored.complete || opts.acceptIncomplete) {
    round.result = scored; delete c.pending;
  } else {
    c.pending = { round: roundIdx, result: scored, leaderLaps: parsed.leaderLaps };
  }
  saveChamp(c);
  return scored;
}

async function launch(c, roundIdx) {
  if (race && race.state === 'running') throw httpErr(409, 'A race is already running.');
  if (await isAcRunning()) throw httpErr(409, 'Assetto Corsa is already running. Close it first.');
  if (c.rounds[roundIdx].result) throw httpErr(409, 'That round already has a result. Reset it to race again.');
  const exe = path.join(config.acRoot, 'acs.exe');
  if (!fs.existsSync(exe)) throw httpErr(500, 'acs.exe not found in ' + config.acRoot);
  writeRaceIni(c, roundIdx);
  const started = Date.now();
  const child = spawn(exe, [], { cwd: config.acRoot, detached: true, stdio: 'ignore' });
  race = { champId: c.id, round: roundIdx, started, pid: child.pid, state: 'running', message: '' };
  child.on('error', (e) => { race.state = 'finished'; race.message = 'Could not start AC: ' + e.message; });
  child.on('exit', () => {
    // AC writes race_out.json as it closes; give it a moment.
    setTimeout(() => {
      race.state = 'finished';
      try {
        const fresh = loadChamp(c.id);
        const r = importResult(fresh, roundIdx, { since: started });
        race.message = r.complete ? 'saved' : 'incomplete';
      } catch (e) { race.message = e.message; race.noRace = !!e.noRace; }
    }, 1500);
  });
  child.unref();
  return race;
}

// ---- http ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = ''; req.on('data', c => { d += c; if (d.length > 5e6) reject(httpErr(413, 'Too large')); });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(httpErr(400, 'Bad JSON')); } });
  });
}
const safeName = (s) => typeof s === 'string' && s.length && !/[\\/]|\.\./.test(s);

function sendImage(res, files) {
  for (const f of files) if (f && fs.existsSync(f)) {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'max-age=86400' });
    return fs.createReadStream(f).pipe(res);
  }
  send(res, 404, 'no image', 'text/plain');
}

async function handle(req, res) {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/champ') { res.writeHead(302, { Location: '/champ/' + u.search }); return res.end(); }
  const p = u.pathname.replace(/^\/champ/, '') || '/'; const q = u.searchParams; const m = req.method;
  let mm;

  if (p === '/api/status') {
    const [ac, steam] = await Promise.all([isAcRunning(), isSteamRunning()]);
    return send(res, 200, { acRoot: config.acRoot, docs: DOCS, data: DATA, acRunning: ac, steamRunning: steam, race });
  }
  if (p === '/api/meta') {
    let player = 'Player', nat = '';
    try { const t = raceini.parseIni(fs.readFileSync(RACE_INI, 'latin1')); player = (t.sections.CAR_0 || {}).DRIVER_NAME || player; nat = (t.sections.CAR_0 || {}).NATIONALITY || ''; } catch (e) { /* none */ }
    return send(res, 200, { weather: raceini.WEATHER, presets: champLib.POINT_PRESETS, nationalities: Object.keys(raceini.NATION_CODES), playerName: player, playerNationality: nat });
  }
  if (p === '/api/content') return send(res, 200, getContent(m === 'POST'));
  if (p === '/api/skins') { if (!safeName(q.get('car'))) throw httpErr(400, 'car'); return send(res, 200, content.listSkins(config.acRoot, q.get('car'))); }
  if (p === '/api/drivers') return send(res, 200, names.makeDrivers(Math.min(60, parseInt(q.get('count'), 10) || 10)));
  if (p === '/api/image') {
    const kind = q.get('kind'); const root = path.join(config.acRoot, 'content');
    if (kind === 'track' && safeName(q.get('track'))) {
      const lay = q.get('layout'); const base = path.join(root, 'tracks', q.get('track'), 'ui');
      const dir = lay && safeName(lay) ? path.join(base, lay) : base;
      const f = q.get('which') === 'outline' ? 'outline.png' : 'preview.png';
      return sendImage(res, [path.join(dir, f), path.join(base, f)]);
    }
    if (kind === 'skin' && safeName(q.get('car')) && safeName(q.get('skin'))) {
      const d = path.join(root, 'cars', q.get('car'), 'skins', q.get('skin'));
      return sendImage(res, [path.join(d, q.get('which') === 'livery' ? 'livery.png' : 'preview.jpg'), path.join(d, 'preview.png'), path.join(d, 'livery.png')]);
    }
    return send(res, 404, 'no image', 'text/plain');
  }

  if (p === '/api/champs' && m === 'GET') return send(res, 200, listChamps());
  if (p === '/api/champs' && m === 'POST') {
    const b = await readBody(req);
    const c = {
      id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7), version: 1,
      name: String(b.name || '').trim(), created: new Date().toISOString(),
      rules: b.rules, rounds: (b.rounds || []).map(r => ({ track: r.track, layout: r.layout || '', trackName: r.trackName || r.track, laps: r.laps, weather: r.weather || 'clear', timeOfDay: r.timeOfDay, temperature: r.temperature, result: null })),
      entrants: (b.entrants || []).map((e, i) => ({ id: 'd' + i, name: String(e.name || ('Driver ' + i)).trim(), nationality: e.nationality || '', car: e.car, skin: e.skin, number: e.number || '', aiLevel: e.aiLevel, aiAggression: e.aiAggression, player: i === 0 })),
    };
    validateChamp(c); saveChamp(c);
    return send(res, 200, champView(c));
  }
  if ((mm = p.match(/^\/api\/champs\/([^/]+)$/))) {
    const c = loadChamp(mm[1]);
    if (m === 'GET') return send(res, 200, champView(c));
    if (m === 'DELETE') { fs.renameSync(champFile(c.id), champFile(c.id) + '.deleted'); return send(res, 200, { ok: true }); }
    if (m === 'PUT') {
      const b = await readBody(req);
      // Editable any time: name, rules, laps/weather/time of upcoming rounds, driver names and AI strength.
      if (b.name) c.name = String(b.name).trim();
      if (b.rules) c.rules = b.rules;
      if (Array.isArray(b.rounds)) b.rounds.forEach((r, i) => { const t = c.rounds[i]; if (t && !t.result) Object.assign(t, { laps: r.laps, weather: r.weather, timeOfDay: r.timeOfDay, temperature: r.temperature }); });
      if (Array.isArray(b.entrants)) b.entrants.forEach((e, i) => { const t = c.entrants[i]; if (t) Object.assign(t, { name: e.name || t.name, nationality: e.nationality, aiLevel: e.aiLevel, aiAggression: e.aiAggression }); });
      validateChamp(c);
      // Re-score saved rounds if the points changed.
      for (const r of c.rounds) if (r.result) {
        const parsed = { rows: r.result.rows.map(x => ({ car: c.entrants.findIndex(e => e.id === x.id), position: x.position, laps: x.laps, totalTime: x.totalTime, bestLap: x.bestLap })),
          fastestCar: c.entrants.findIndex(e => e.id === (r.result.rows.find(x => x.fastestLap) || {}).id),
          poleCar: c.entrants.findIndex(e => e.id === (r.result.rows.find(x => x.pole) || {}).id), complete: r.result.complete, raceLaps: r.result.raceLaps };
        const s = champLib.scoreRound(c, parsed); r.result.rows = s.rows;
      }
      saveChamp(c); return send(res, 200, champView(c));
    }
  }
  if ((mm = p.match(/^\/api\/champs\/([^/]+)\/rounds\/(\d+)\/(launch|import|accept|discard|reset)$/)) && m === 'POST') {
    const c = loadChamp(mm[1]); const ri = Number(mm[2]); const act = mm[3];
    if (!c.rounds[ri]) throw httpErr(404, 'No such round');
    if (act === 'launch') { const r = await launch(c, ri); return send(res, 200, { race: r }); }
    if (act === 'import') { importResult(c, ri, {}); return send(res, 200, champView(loadChamp(c.id))); }
    if (act === 'accept') {
      if (!c.pending || c.pending.round !== ri) throw httpErr(409, 'Nothing waiting for this round.');
      c.rounds[ri].result = c.pending.result; delete c.pending; saveChamp(c); return send(res, 200, champView(c));
    }
    if (act === 'discard') { delete c.pending; saveChamp(c); return send(res, 200, champView(c)); }
    if (act === 'reset') { c.rounds[ri].result = null; if (c.pending && c.pending.round === ri) delete c.pending; saveChamp(c); return send(res, 200, champView(c)); }
  }
  if (p === '/api/race/clear' && m === 'POST') { if (race && race.state !== 'running') race = null; return send(res, 200, { ok: true }); }

  // static
  if (m === 'GET') {
    const rel = p === '/' ? 'index.html' : p.slice(1);
    if (!safeName(rel.replace(/\//g, '_'))) return send(res, 404, 'not found', 'text/plain');
    const f = path.join(__dirname, 'public', rel);
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
  }
  send(res, 404, { error: 'Not found' });
}

// Entry point for ../server.js: answers every /champ request.
function route(req, res) {
  handle(req, res).catch(e => send(res, e.code && e.code < 600 ? e.code : 500, { error: e.message }));
}

module.exports = { route, handle, importResult, writeRaceIni, loadChamp, saveChamp };