// Championship logic: reading AC results, scoring, standings.
'use strict';

const POINT_PRESETS = {
  f1: { label: 'Formula 1 (25-18-15-12-10-8-6-4-2-1)', points: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1], fastestLap: 0, fastestLapTop10: true, pole: 0 },
  f1_fl: { label: 'Formula 1 2019-2024 (+1 fastest lap in the top 10)', points: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1], fastestLap: 1, fastestLapTop10: true, pole: 0 },
  f1_classic: { label: 'Formula 1 2003-2009 (10-8-6-5-4-3-2-1)', points: [10, 8, 6, 5, 4, 3, 2, 1], fastestLap: 0, fastestLapTop10: false, pole: 0 },
  motogp: { label: 'MotoGP (25-20-16-13-11-10...1)', points: [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], fastestLap: 0, fastestLapTop10: false, pole: 0 },
};

function bestValid(laps) {
  let best = null;
  for (const l of laps) if (l.time > 0 && !(l.cuts > 0) && (best == null || l.time < best)) best = l.time;
  return best;
}

// race_out.json -> { complete, raceLaps, rows:[{car, position, laps, totalTime, bestLap}], fastestCar, poleCar }
function parseRaceOut(out, entrantCount) {
  const sessions = out.sessions || [];
  let race = null, quali = null;
  for (const s of sessions) { if (s.type === 3) race = s; if (s.type === 2) quali = s; }
  if (!race || !Array.isArray(race.raceResult)) {
    const e = new Error(quali || sessions.length ? 'The race never started (AC was closed before it), so nothing was scored. Press Start race to run this round again.' : 'The results file has no race in it.');
    e.code = 409; e.noRace = true; throw e;
  }
  const lapsBy = {};
  for (const l of race.laps || []) (lapsBy[l.car] = lapsBy[l.car] || []).push(l);
  const order = race.raceResult.filter(c => c >= 0 && c < entrantCount);
  const rows = order.map((car, i) => {
    const laps = lapsBy[car] || [];
    return { car, position: i + 1, laps: laps.length, totalTime: laps.reduce((a, l) => a + (l.time > 0 ? l.time : 0), 0), bestLap: bestValid(laps) };
  });
  const raceLaps = race.lapsCount || 0;
  const leaderLaps = rows.length ? Math.max.apply(null, rows.map(r => r.laps)) : 0;
  let fastestCar = null, fastest = null;
  for (const r of rows) if (r.bestLap && (fastest == null || r.bestLap < fastest)) { fastest = r.bestLap; fastestCar = r.car; }
  let poleCar = null, pole = null;
  if (quali) {
    const qb = {};
    for (const l of quali.laps || []) (qb[l.car] = qb[l.car] || []).push(l);
    for (const c of Object.keys(qb)) { const b = bestValid(qb[c]); if (b && (pole == null || b < pole)) { pole = b; poleCar = Number(c); } }
  }
  return {
    complete: raceLaps > 0 && leaderLaps >= raceLaps,
    raceLaps, leaderLaps, rows, fastestCar, fastestLap: fastest, poleCar, poleTime: pole,
    playerLaps: (lapsBy[0] || []).length,
  };
}

function pointsFor(rules, position) {
  return rules.points[position - 1] || 0;
}

// Turns a parsed result into a stored round result keyed by entrant id.
function scoreRound(champ, parsed) {
  const rules = champ.rules;
  const ids = champ.entrants.map(e => e.id);
  const rows = parsed.rows.map(r => {
    let pts = pointsFor(rules, r.position);
    const fl = r.car === parsed.fastestCar;
    const pole = r.car === parsed.poleCar;
    if (fl && rules.fastestLap && (!rules.fastestLapTop10 || r.position <= 10)) pts += rules.fastestLap;
    if (pole && rules.pole) pts += rules.pole;
    return { id: ids[r.car], position: r.position, laps: r.laps, totalTime: r.totalTime, bestLap: r.bestLap, fastestLap: fl, pole, points: pts };
  });
  return { complete: parsed.complete, raceLaps: parsed.raceLaps, rows };
}

// Standings with F1 countback for ties (most wins, then most 2nds, ...).
function standings(champ) {
  const map = {};
  for (const e of champ.entrants) map[e.id] = { id: e.id, name: e.name, points: 0, wins: 0, podiums: 0, finishes: [], perRound: {}, progression: [] };
  champ.rounds.forEach((rd, ri) => {
    if (!rd.result) return;
    for (const r of rd.result.rows) {
      const s = map[r.id]; if (!s) continue;
      s.points += r.points;
      if (r.position === 1) s.wins++;
      if (r.position <= 3) s.podiums++;
      s.finishes.push(r.position);
      s.perRound[ri] = { position: r.position, points: r.points, fastestLap: r.fastestLap, pole: r.pole };
    }
    for (const id of Object.keys(map)) map[id].progression[ri] = map[id].points;
  });
  const list = Object.values(map);
  const maxPos = champ.entrants.length;
  const countback = (s) => { const c = new Array(maxPos + 1).fill(0); for (const p of s.finishes) c[p]++; return c; };
  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const ca = countback(a), cb = countback(b);
    for (let p = 1; p <= maxPos; p++) if (cb[p] !== ca[p]) return cb[p] - ca[p];
    return 0;
  });
  list.forEach((s, i) => {
    s.rank = i + 1;
    s.best = s.finishes.length ? Math.min.apply(null, s.finishes) : null;
    s.gap = list[0].points - s.points;
  });
  return list;
}

// Points still on offer, to say whether the title is already decided.
function maxRemaining(champ) {
  const left = champ.rounds.filter(r => !r.result).length;
  const top = (champ.rules.points[0] || 0) + (champ.rules.fastestLap || 0) + (champ.rules.pole || 0);
  return left * top;
}

module.exports = { POINT_PRESETS, parseRaceOut, scoreRound, standings, maxRemaining };
