// Run: node --test championship/tests
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'acchamp-'));
const DOCS = path.join(TMP, 'docs');
fs.mkdirSync(path.join(DOCS, 'cfg'), { recursive: true });
fs.mkdirSync(path.join(DOCS, 'out'), { recursive: true });
process.env.ACC_DOCS = DOCS;
process.env.ACC_DATA = path.join(TMP, 'data');

const REAL_DOCS = path.join(os.homedir(), 'Documents', 'Assetto Corsa');
const realIni = path.join(REAL_DOCS, 'cfg', 'race.ini');
if (fs.existsSync(realIni)) fs.copyFileSync(realIni, path.join(DOCS, 'cfg', 'race.ini'));

const champ = require('../lib/champ');
const raceini = require('../lib/raceini');
const routes = require('../routes');

// A finished race: `order` = car indices in finishing order, every car did `laps` laps.
function raceOut(track, order, laps, opts) {
  opts = opts || {};
  const lapRows = [];
  order.forEach((car, pos) => {
    const n = opts.lapsFor && opts.lapsFor[car] != null ? opts.lapsFor[car] : laps;
    for (let l = 0; l < n; l++) lapRows.push({ lap: l, car, sectors: [], time: 90000 + pos * 300 + (car === opts.fastest && l === 2 ? -10000 : 0), cuts: 0, tyre: '' });
  });
  const sessions = [];
  if (opts.pole != null) sessions.push({ name: 'Qualifying', type: 2, lapsCount: 0, laps: order.map(car => ({ lap: 0, car, time: car === opts.pole ? 85000 : 87000 + car, cuts: 0 })), bestLaps: [] });
  sessions.push({ name: 'Race', type: 3, lapsCount: laps, laps: lapRows, raceResult: order, bestLaps: [] });
  return { track, number_of_sessions: sessions.length, players: order.map(i => ({ name: 'x' + i })), sessions, extras: [] };
}

test('real race_out.json from the last race is read and flagged unfinished', (t) => {
  const f = path.join(REAL_DOCS, 'out', 'race_out.json');
  if (!fs.existsSync(f)) return t.skip('no real results file');
  const out = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!out.sessions.some(s => s.type === 3)) {
    // Game closed during qualifying: nothing to score, and it says so.
    assert.throws(() => champ.parseRaceOut(out, 20), e => e.noRace && /never started/.test(e.message));
    return;
  }
  const p = champ.parseRaceOut(out, 20);
  assert.strictEqual(p.rows.length, 20);
  assert.strictEqual(p.complete, false, 'leader did ' + p.leaderLaps + ' of ' + p.raceLaps);
  assert.ok(p.fastestCar != null);
});

test('F1 points: top 10 score 25..1, 11th and below score nothing', () => {
  const c = { rules: champ.POINT_PRESETS.f1, entrants: Array.from({ length: 14 }, (_, i) => ({ id: 'd' + i })) };
  const order = [3, 0, 5, 1, 2, 4, 6, 7, 8, 9, 10, 11, 12, 13];
  const s = champ.scoreRound(c, champ.parseRaceOut(raceOut('t', order, 5, { fastest: 12 }), 14));
  assert.deepStrictEqual(s.rows.map(r => r.points), [25, 18, 15, 12, 10, 8, 6, 4, 2, 1, 0, 0, 0, 0]);
  assert.strictEqual(s.rows[0].id, 'd3');
  assert.strictEqual(s.complete, true);
  assert.ok(s.rows.find(r => r.id === 'd12').fastestLap);
});

test('fastest-lap point only counts inside the top 10 (2019-2024 rule)', () => {
  const c = { rules: champ.POINT_PRESETS.f1_fl, entrants: Array.from({ length: 12 }, (_, i) => ({ id: 'd' + i })) };
  const order = Array.from({ length: 12 }, (_, i) => i);
  const a = champ.scoreRound(c, champ.parseRaceOut(raceOut('t', order, 5, { fastest: 11 }), 12));
  assert.strictEqual(a.rows[11].points, 0);
  const b = champ.scoreRound(c, champ.parseRaceOut(raceOut('t', order, 5, { fastest: 4 }), 12));
  assert.strictEqual(b.rows[4].points, 11);
});

test('standings add up and break ties by countback', () => {
  const c = { rules: champ.POINT_PRESETS.f1, entrants: Array.from({ length: 4 }, (_, i) => ({ id: 'd' + i, name: 'D' + i })), rounds: [] };
  // d0: 1st + 2nd = 43, d1: 2nd + 1st = 43 -> tie; both have one win and one 2nd -> then d2/d3.
  // Third round decides: d1 wins -> d1 leads.
  const r = (order) => ({ result: champ.scoreRound(c, champ.parseRaceOut(raceOut('t', order, 3), 4)) });
  c.rounds = [r([0, 1, 2, 3]), r([1, 0, 3, 2])];
  let st = champ.standings(c);
  assert.strictEqual(st[0].points, 43); assert.strictEqual(st[1].points, 43);
  c.rounds.push(r([2, 3, 1, 0]));
  st = champ.standings(c);
  // d1: 43+15=58, d0: 43+12=55, d2: 15+12+25=52, d3: 12+15+18=45
  assert.deepStrictEqual(st.map(s => s.id + ':' + s.points), ['d1:58', 'd0:55', 'd2:52', 'd3:45']);
  assert.deepStrictEqual(st[0].progression, [18, 43, 58]);
  // Countback: equal points, more wins ranks higher.
  const c2 = { rules: { points: [10, 6, 4, 0] }, entrants: c.entrants, rounds: [] };
  const r2 = (order) => ({ result: champ.scoreRound(c2, champ.parseRaceOut(raceOut('t', order, 3), 4)) });
  c2.rounds = [r2([1, 2, 0, 3]), r2([1, 2, 0, 3]), r2([2, 0, 1, 3])]; // d1 10+10+4=24, d2 6+6+10=22
  c2.rounds.push(r2([2, 3, 0, 1])); // d2 32, d1 24
  c2.rounds.push(r2([0, 1, 3, 2])); // d1 30, d2 32 ... no tie; make one:
  c2.rounds = [r2([0, 1, 2, 3]), r2([1, 2, 3, 0])]; // d0 10+0=10, d1 6+10=16, d2 4+6=10, d3 0+4=4
  st = champ.standings(c2);
  assert.strictEqual(st[0].id, 'd1');
  assert.strictEqual(st[1].id, 'd0', 'd0 has a win, d2 has none');
  assert.strictEqual(st[2].id, 'd2');
});

test('race.ini keeps CM/CSP extras and writes the championship grid', () => {
  const tpl = fs.existsSync(path.join(DOCS, 'cfg', 'race.ini')) ? raceini.parseIni(fs.readFileSync(path.join(DOCS, 'cfg', 'race.ini'), 'latin1')) : null;
  const c = { rules: { points: [1], penalties: true, qualifyingMinutes: 10, timeMult: 1 },
    entrants: [{ name: 'Me', car: 'ks_mazda_mx5_cup', skin: '00_official', nationality: 'Israel' },
      { name: 'Marco Rossi', car: 'ks_mazda_mx5_cup', skin: '01', nationality: 'Italy', aiLevel: 95, aiAggression: 60 },
      { name: 'Tom Walker', car: 'ks_mazda_mx5_cup', skin: '02', nationality: 'Great Britain', aiLevel: 90, aiAggression: 40 }] };
  const txt = raceini.buildRaceIni(tpl, c, { track: 'imola', layout: '', laps: 7, weather: 'rain', timeOfDay: 18 * 60, temperature: 15 },
    { geotags: ['44° 20′ 38″ N', '11° 42′ 59″ E'] }, 'yanivbd');
  const ini = raceini.parseIni(txt).sections;
  assert.strictEqual(ini.RACE.TRACK, 'imola'); assert.strictEqual(ini.RACE.CARS, '3'); assert.strictEqual(ini.RACE.RACE_LAPS, '7');
  assert.ok(!ini.CAR_3, 'old CAR_ sections from the template are dropped');
  assert.strictEqual(ini.CAR_0.DRIVER_NAME, 'yanivbd'); assert.strictEqual(ini.CAR_0.MODEL, '-');
  assert.strictEqual(ini.CAR_2.DRIVER_NAME, 'Tom Walker'); assert.strictEqual(ini.CAR_2.AI_LEVEL, '90'); assert.strictEqual(ini.CAR_2.NATION_CODE, 'GBR');
  assert.strictEqual(ini.SESSION_0.TYPE, '2'); assert.strictEqual(ini.SESSION_1.TYPE, '3'); assert.strictEqual(ini.SESSION_1.LAPS, '7');
  assert.ok(!ini.SESSION_2);
  assert.strictEqual(ini.REMOTE.ACTIVE, '0'); assert.strictEqual(ini.REPLAY.ACTIVE, '0');
  assert.strictEqual(ini.LIGHTING.SUN_ANGLE, '80.00');
  assert.strictEqual(ini.LIGHTING.__CM_WEATHER_TYPE, '7'); assert.strictEqual(ini.WEATHER.NAME, 'sol_35_rain');
  assert.ok(Math.abs(Number(ini.LIGHTING.__TRACK_GEOTAG_LAT) - 44.344) < 0.01);
  assert.ok(!('__TRACK_TIMEZONE_OFFSET' in ini.LIGHTING));
  if (tpl) assert.strictEqual(ini.LIGHTING.__CM_WEATHER_CONTROLLER, tpl.sections.LIGHTING.__CM_WEATHER_CONTROLLER, 'Pure controller kept');
  // No qualifying -> race session gets a starting position.
  c.rules.qualifyingMinutes = 0;
  const ini2 = raceini.parseIni(raceini.buildRaceIni(tpl, c, { track: 'imola', laps: 3, startPosition: 2 }, null, 'x')).sections;
  assert.strictEqual(ini2.SESSION_0.TYPE, '3'); assert.strictEqual(ini2.SESSION_0.STARTING_POSITION, '2');
});

// ---- the HTTP API, end to end ----
function call(method, url, body) {
  return new Promise((resolve) => {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    req.method = method; req.url = url; req.headers = {};
    const res = { code: 0, headers: {}, writeHead(c, h) { this.code = c; this.headers = h || {}; }, end(b) { let j = null; try { j = JSON.parse(String(b || '')); } catch (e) { j = String(b || ''); } resolve({ code: this.code, body: j }); } };
    routes.route(req, res);
  });
}

test('API: create, race three rounds, unfinished race, rescoring, reset', async () => {
  const N = 12;
  const entrants = Array.from({ length: N }, (_, i) => ({ name: i ? 'AI ' + i : 'Me', nationality: 'Italy', car: 'car_x', skin: 's' + i, aiLevel: 80 + i, aiAggression: 50 }));
  let r = await call('POST', '/champ/api/champs', { name: 'Test Cup', rules: Object.assign({ qualifyingMinutes: 0 }, champ.POINT_PRESETS.f1),
    rounds: [{ track: 'imola', trackName: 'Imola', laps: 5 }, { track: 'monza', trackName: 'Monza', laps: 5 }, { track: 'spa', trackName: 'Spa', laps: 5 }], entrants });
  assert.strictEqual(r.code, 200, JSON.stringify(r.body));
  const id = r.body.id;
  const out = path.join(DOCS, 'out', 'race_out.json');
  const order1 = [4, 0, 2, 1, 3, 5, 6, 7, 8, 9, 10, 11];

  // Wrong track is refused.
  fs.writeFileSync(out, JSON.stringify(raceOut('monza', order1, 5)));
  r = await call('POST', '/champ/api/champs/' + id + '/rounds/0/import');
  assert.strictEqual(r.code, 409);

  fs.writeFileSync(out, JSON.stringify(raceOut('imola', order1, 5, { fastest: 0 })));
  r = await call('POST', '/champ/api/champs/' + id + '/rounds/0/import');
  assert.strictEqual(r.code, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.standings[0].id, 'd4'); assert.strictEqual(r.body.standings[0].points, 25);
  assert.strictEqual(r.body.standings[1].id, 'd0'); assert.strictEqual(r.body.standings[1].points, 18);

  // Round 2 quit after 2 laps: held as pending, not scored.
  fs.writeFileSync(out, JSON.stringify(raceOut('monza', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 5, { lapsFor: Object.fromEntries(Array.from({ length: N }, (_, i) => [i, 2])) })));
  r = await call('POST', '/champ/api/champs/' + id + '/rounds/1/import');
  assert.ok(r.body.pending, 'unfinished race waits for a decision');
  assert.strictEqual(r.body.rounds[1].result, null);
  r = await call('POST', '/champ/api/champs/' + id + '/rounds/1/discard');
  assert.ok(!r.body.pending);

  fs.writeFileSync(out, JSON.stringify(raceOut('monza', [0, 4, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11], 5)));
  r = await call('POST', '/champ/api/champs/' + id + '/rounds/1/import');
  assert.strictEqual(r.body.standings[0].id, 'd0'); assert.strictEqual(r.body.standings[0].points, 43);
  assert.strictEqual(r.body.standings[1].points, 43, 'd4 also 43, behind on countback? both one win, one 2nd');

  fs.writeFileSync(out, JSON.stringify(raceOut('spa', [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0], 5)));
  r = await call('POST', '/champ/api/champs/' + id + '/rounds/2/import');
  const st = r.body.standings;
  assert.strictEqual(st.find(s => s.id === 'd0').points, 43, 'last place scores nothing');
  assert.strictEqual(r.body.rounds.filter(x => x.result).length, 3);
  // d4 finished 8th in round 3 -> 4 points
  assert.strictEqual(st.find(s => s.id === 'd4').points, 47);

  // Changing points re-scores old rounds.
  r = await call('PUT', '/champ/api/champs/' + id, { rules: Object.assign({}, r.body.rules, { points: [10, 8, 6, 5, 4, 3, 2, 1] }) });
  assert.strictEqual(r.body.standings.find(s => s.id === 'd0').points, 18);

  r = await call('POST', '/champ/api/champs/' + id + '/rounds/2/reset');
  assert.strictEqual(r.body.rounds[2].result, null);
  r = await call('GET', '/champ/api/champs');
  assert.strictEqual(r.body[0].done, 2);
});
