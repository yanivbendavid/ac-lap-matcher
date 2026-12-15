'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const app = $('#app');
let META = null, CONTENT = null, STATUS = {};
const skinCache = {};

const FLAGS = { Argentina: 'AR', Australia: 'AU', Austria: 'AT', Belgium: 'BE', Brazil: 'BR', Canada: 'CA', China: 'CN', 'Czech Republic': 'CZ', Denmark: 'DK', Finland: 'FI', France: 'FR', Germany: 'DE', 'Great Britain': 'GB', Ireland: 'IE', Israel: 'IL', Italy: 'IT', Japan: 'JP', Mexico: 'MX', Monaco: 'MC', Netherlands: 'NL', 'New Zealand': 'NZ', Norway: 'NO', Poland: 'PL', Portugal: 'PT', Spain: 'ES', Sweden: 'SE', Switzerland: 'CH', Thailand: 'TH', USA: 'US' };
const flag = (n) => { const c = FLAGS[n]; return c ? '<span class="cc" title="' + esc(n) + '">' + c + '</span>' : ''; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (ms) => { if (!ms) return '-'; const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000; return m + ':' + s.toFixed(3).padStart(6, '0'); };
const fmtClock = (min) => String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

async function api(url, opts) {
  opts = opts || {};
  const r = await fetch(url, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, err ? 6000 : 3000); }
const trackImg = (t, l, which) => 'api/image?kind=track&track=' + encodeURIComponent(t) + '&layout=' + encodeURIComponent(l || '') + (which ? '&which=' + which : '');
const skinImg = (c, s) => 'api/image?kind=skin&car=' + encodeURIComponent(c) + '&skin=' + encodeURIComponent(s);
async function skins(car) { if (!skinCache[car]) skinCache[car] = await api('api/skins?car=' + encodeURIComponent(car)); return skinCache[car]; }
const carName = (id) => { const c = CONTENT && CONTENT.cars.find(x => x.id === id); return c ? c.name : id; };
const weatherLabel = (id) => ((META.weather.find(w => w.id === id) || {}).label || id);

// ---------- status bar ----------
async function pollStatus() {
  try { STATUS = await api('api/status'); } catch (e) { STATUS = {}; }
  $('#status').innerHTML = '<span><span class="dot ' + (STATUS.steamRunning ? 'on' : 'off') + '"></span>Steam</span>' +
    '<span><span class="dot ' + (STATUS.acRunning ? 'on' : '') + '"></span>' + (STATUS.acRunning ? 'AC running' : 'AC closed') + '</span>';
  if (pollStatus.onChange) pollStatus.onChange(STATUS);
}
setInterval(pollStatus, 2500);

// ---------- router ----------
async function route() {
  pollStatus.onChange = null;
  const h = location.hash.replace(/^#\/?/, '');
  try {
    if (!META) META = await api('api/meta');
    if (h === 'new' || h.startsWith('new?')) return await viewNew(new URLSearchParams(h.split('?')[1] || ''));
    if (h.startsWith('c/')) return await viewChamp(h.slice(2).split('/')[0], h.split('/')[2]);
    return await viewHome();
  } catch (e) { app.innerHTML = '<div class="banner err">' + esc(e.message) + '</div>'; }
}
window.addEventListener('hashchange', route);

// ---------- home ----------
async function viewHome() {
  const list = await api('api/champs');
  app.innerHTML = '<div class="row" style="justify-content:space-between;margin-bottom:18px"><div><h1>Championships</h1><div class="sub">Run a season across several tracks with the same drivers. Points add up after every race.</div></div>' +
    '<a href="#/new"><button class="primary big">+ New championship</button></a></div>' +
    (list.length ? '<div class="cards">' + list.map(c => {
      const pct = Math.round(100 * c.done / c.rounds);
      return '<a class="card" href="#/c/' + c.id + '"><div class="t">' + esc(c.name) + '</div>' +
        '<div class="muted">Round ' + Math.min(c.done + 1, c.rounds) + ' of ' + c.rounds + (c.done === c.rounds ? ' · finished' : '') + '</div>' +
        '<div class="progress"><div style="width:' + pct + '%"></div></div>' +
        '<div class="row" style="justify-content:space-between"><span>' + (c.leader ? 'Leader: <b>' + esc(c.leader) + '</b>' : '<span class="muted">Not started</span>') + '</span>' +
        (c.player && c.done ? '<span>You: <b>P' + c.player.rank + '</b> · ' + c.player.points + ' pts</span>' : '') + '</div></a>';
    }).join('') + '</div>' : '<div class="panel muted">No championships yet. Create one to get started.</div>');
}

// ---------- new championship ----------
async function viewNew(params) {
  params = params || new URLSearchParams();
  app.innerHTML = '<div class="panel"><span class="spinner"></span>Loading your cars and tracks… (the first time takes a little while)</div>';
  if (!CONTENT) CONTENT = await api('api/content');
  const S = {
    name: '', cars: [], rounds: [], aiCount: 15, levelMin: 85, levelMax: 98, aggMin: 40, aggMax: 85,
    entrants: [], preset: 'f1', rules: Object.assign({ penalties: true, jumpStart: 1, qualifyingMinutes: 10, practiceMinutes: 0, timeMult: 1 }, META.presets.f1),
    defaults: { laps: 10, weather: 'clear', timeOfDay: 14 * 60, temperature: 22 },
  };
  S.rules.points = S.rules.points.slice();
  app.innerHTML = `
  <h1>New championship</h1><div class="sub">Pick the car, the calendar and the field. You can change names, laps and points later.</div>
  <div class="panel"><label class="f">Championship name<input id="n-name" class="wide" placeholder="e.g. 2027 GT3 Cup"></label></div>
  <div class="grid2">
    <div class="panel"><h2>1 · Car</h2>
      <input id="car-q" class="wide" placeholder="Search ${CONTENT.cars.length} cars (name, brand, class)…">
      <div id="car-res" class="search-results" hidden></div><div id="car-chips" style="margin-top:8px"></div>
      <div class="muted" style="font-size:12px;margin-top:8px">Add more than one car for a mixed grid. Cars are shared out across the field.</div>
    </div>
    <div class="panel"><h2>2 · Calendar</h2>
      <input id="trk-q" class="wide" placeholder="Search ${CONTENT.tracks.length} tracks…">
      <div id="trk-res" class="search-results" hidden></div>
      <div class="row" style="margin-top:10px">
        <label class="f">Laps<input id="d-laps" type="number" min="1" value="${S.defaults.laps}"></label>
        <label class="f">Weather<select id="d-weather">${META.weather.map(w => `<option value="${w.id}">${w.label}</option>`).join('')}</select></label>
        <label class="f">Time<input id="d-time" type="time" value="14:00"></label>
        <label class="f">Temp °C<input id="d-temp" type="number" value="22"></label>
      </div>
      <div class="muted" style="font-size:12px;margin-top:6px">New rounds take these settings; change each round below.</div>
    </div>
  </div>
  <div class="panel"><h2>Rounds</h2><div id="rounds"><div class="muted">Search above and click a track to add it.</div></div></div>
  <div class="panel"><h2>3 · Drivers</h2>
    <div class="row">
      <label class="f">AI opponents<input id="ai-n" type="number" min="1" max="59" value="${S.aiCount}"></label>
      <label class="f">AI strength min–max %<span class="row"><input id="lv-min" type="number" value="${S.levelMin}"><input id="lv-max" type="number" value="${S.levelMax}"></span></label>
      <label class="f">Aggression min–max %<span class="row"><input id="ag-min" type="number" value="${S.aggMin}"><input id="ag-max" type="number" value="${S.aggMax}"></span></label>
      <button id="gen" class="primary">Generate drivers</button>
      <span id="pit-note" class="muted"></span>
    </div>
    <div id="ents" class="scroll" style="margin-top:12px"></div>
  </div>
  <div class="panel"><h2>4 · Rules</h2>
    <div class="row">
      <label class="f">Points system<select id="preset">${Object.entries(META.presets).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('')}<option value="custom">Custom</option></select></label>
      <label class="f" style="flex:1">Points for 1st, 2nd, 3rd… (comma separated)<input id="pts" class="wide" value="${S.rules.points.join(', ')}"></label>
    </div>
    <div class="row" style="margin-top:10px">
      <label class="f">Fastest lap bonus<input id="fl" type="number" min="0" value="${S.rules.fastestLap}"></label>
      <label class="f">…only if finishing top 10<select id="fl10"><option value="1">Yes</option><option value="0">No</option></select></label>
      <label class="f">Pole bonus<input id="pole" type="number" min="0" value="${S.rules.pole}"></label>
      <label class="f">Practice min<input id="prac" type="number" min="0" value="0"></label>
      <label class="f">Qualifying min<input id="quali" type="number" min="0" value="10"></label>
      <label class="f">Time speed ×<input id="tmult" type="number" min="0" value="1"></label>
      <label class="f">Penalties<select id="pen"><option value="1">On</option><option value="0">Off</option></select></label>
    </div>
    <div class="muted" style="font-size:12px;margin-top:8px">With qualifying at 0 the grid uses your start position from each round's settings (default: middle).</div>
  </div>
  <div class="row" style="justify-content:flex-end"><a href="#/"><button>Cancel</button></a><button id="create" class="primary big">Create championship</button></div>`;

  // --- cars
  const carQ = $('#car-q'), carRes = $('#car-res');
  carQ.oninput = () => {
    const q = carQ.value.trim().toLowerCase();
    if (q.length < 2) { carRes.hidden = true; return; }
    const hits = CONTENT.cars.filter(c => (c.name + ' ' + c.brand + ' ' + c.cls + ' ' + c.id).toLowerCase().includes(q)).slice(0, 60);
    carRes.hidden = false;
    carRes.innerHTML = hits.map(c => `<div data-id="${esc(c.id)}"><span>${esc(c.name)}</span><span class="muted">${esc(c.cls)} ${esc(c.year)}</span></div>`).join('') || '<div class="muted">No match</div>';
  };
  carRes.onclick = async (e) => {
    const d = e.target.closest('[data-id]'); if (!d) return;
    if (!S.cars.includes(d.dataset.id)) S.cars.push(d.dataset.id);
    carRes.hidden = true; carQ.value = ''; drawCars();
    await skins(d.dataset.id);
    if (!S.entrants.length) await generate(); else toast('Car added. Click "Generate drivers" to share cars across the field.');
  };
  function drawCars() {
    $('#car-chips').innerHTML = S.cars.map((c, i) => `<span class="chip">${esc(carName(c))} <button class="small" data-rm="${i}">✕</button></span>`).join('');
  }
  $('#car-chips').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { S.cars.splice(+b.dataset.rm, 1); drawCars(); } };

  // --- tracks
  const trkQ = $('#trk-q'), trkRes = $('#trk-res');
  trkQ.oninput = () => {
    const q = trkQ.value.trim().toLowerCase();
    if (q.length < 2) { trkRes.hidden = true; return; }
    const hits = CONTENT.tracks.map((t, i) => [t, i]).filter(([t]) => (t.name + ' ' + t.id + ' ' + t.layout + ' ' + t.country + ' ' + t.city).toLowerCase().includes(q)).slice(0, 60);
    trkRes.hidden = false;
    trkRes.innerHTML = hits.map(([t, i]) => `<div data-i="${i}"><span>${esc(t.name)}</span><span class="muted">${esc(t.country)} · ${t.pitboxes || '?'} pits</span></div>`).join('') || '<div class="muted">No match</div>';
  };
  trkRes.onclick = (e) => {
    const d = e.target.closest('[data-i]'); if (!d) return;
    const t = CONTENT.tracks[+d.dataset.i];
    S.rounds.push({ track: t.id, layout: t.layout, trackName: t.name, pitboxes: t.pitboxes, laps: +$('#d-laps').value || 10, weather: $('#d-weather').value,
      timeOfDay: timeVal($('#d-time').value), temperature: +$('#d-temp').value });
    trkRes.hidden = true; trkQ.value = ''; drawRounds(); pitNote();
  };
  const timeVal = (v) => { const [h, m] = (v || '14:00').split(':').map(Number); return h * 60 + (m || 0); };
  function drawRounds() {
    const el = $('#rounds');
    if (!S.rounds.length) { el.innerHTML = '<div class="muted">Search above and click a track to add it.</div>'; return; }
    el.innerHTML = S.rounds.map((r, i) => `<div class="round-row"><div class="rn">${i + 1}</div><img src="${trackImg(r.track, r.layout)}" onerror="this.style.visibility='hidden'">
      <div><b>${esc(r.trackName)}</b><div class="row" style="margin-top:6px">
        <label class="f">Laps<input type="number" min="1" data-k="laps" data-i="${i}" value="${r.laps}"></label>
        <label class="f">Weather<select data-k="weather" data-i="${i}">${META.weather.map(w => `<option value="${w.id}" ${w.id === r.weather ? 'selected' : ''}>${w.label}</option>`).join('')}</select></label>
        <label class="f">Time<input type="time" data-k="timeOfDay" data-i="${i}" value="${fmtClock(r.timeOfDay)}"></label>
        <label class="f">Temp °C<input type="number" data-k="temperature" data-i="${i}" value="${r.temperature}"></label></div></div>
      <div class="row"><button class="small" data-mv="${i}" data-d="-1">▲</button><button class="small" data-mv="${i}" data-d="1">▼</button><button class="small danger" data-del="${i}">✕</button></div></div>`).join('');
  }
  $('#rounds').onchange = (e) => {
    const k = e.target.dataset.k; if (!k) return; const r = S.rounds[+e.target.dataset.i];
    r[k] = k === 'weather' ? e.target.value : k === 'timeOfDay' ? timeVal(e.target.value) : +e.target.value;
  };
  $('#rounds').onclick = (e) => {
    const mv = e.target.closest('[data-mv]'), del = e.target.closest('[data-del]');
    if (mv) { const i = +mv.dataset.mv, j = i + (+mv.dataset.d); if (j >= 0 && j < S.rounds.length) { [S.rounds[i], S.rounds[j]] = [S.rounds[j], S.rounds[i]]; drawRounds(); } }
    if (del) { S.rounds.splice(+del.dataset.del, 1); drawRounds(); pitNote(); }
  };
  function maxGrid() { const p = S.rounds.map(r => r.pitboxes).filter(Boolean); return p.length ? Math.min.apply(null, p) : 60; }
  function pitNote() { const m = maxGrid(); $('#pit-note').textContent = S.rounds.length ? 'Your tracks fit up to ' + m + ' cars (' + (m - 1) + ' AI).' : ''; }

  // --- drivers
  async function generate() {
    if (!S.cars.length) return toast('Pick a car first.', true);
    let n = Math.max(1, Math.min(59, +$('#ai-n').value || 15));
    if (n + 1 > maxGrid()) { n = maxGrid() - 1; $('#ai-n').value = n; toast('Cut to ' + n + ' AI to fit the smallest pit lane.'); }
    const lv = [+$('#lv-min').value, +$('#lv-max').value].sort((a, b) => a - b), ag = [+$('#ag-min').value, +$('#ag-max').value].sort((a, b) => a - b);
    const people = await api('api/drivers?count=' + n);
    const used = {};
    const pickSkin = async (car, avoid) => {
      const list = await skins(car); if (!list.length) return { id: '', number: '' };
      used[car] = used[car] || new Set();
      const free = list.filter(s => !used[car].has(s.id) && s.id !== avoid);
      const s = free.length ? free[Math.floor(Math.random() * free.length)] : list[Math.floor(Math.random() * list.length)];
      used[car].add(s.id); return s;
    };
    const pCar = S.cars[0]; const want = S.playerSkin && (await skins(pCar)).find(s => s.id === S.playerSkin);
    const pSkin = want ? (used[pCar] = new Set([want.id]), want) : await pickSkin(pCar);
    S.entrants = [{ name: META.playerName, nationality: META.playerNationality || 'Israel', car: pCar, skin: pSkin.id, number: pSkin.number, player: true }];
    for (let i = 0; i < n; i++) {
      const car = S.cars[(i + 1) % S.cars.length]; const sk = await pickSkin(car);
      // Spread strength evenly from max to min, then shuffle so the grid isn't sorted.
      const f = n === 1 ? 0 : i / (n - 1);
      S.entrants.push({ name: people[i].name, nationality: people[i].nationality, car, skin: sk.id, number: sk.number,
        aiLevel: Math.round(lv[1] - f * (lv[1] - lv[0])), aiAggression: Math.round(ag[0] + Math.random() * (ag[1] - ag[0])) });
    }
    const ai = S.entrants.slice(1); for (let i = ai.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ai[i], ai[j]] = [ai[j], ai[i]]; }
    S.entrants = [S.entrants[0]].concat(ai);
    drawEnts();
  }
  $('#gen').onclick = generate;
  async function drawEnts() {
    for (const c of S.cars) await skins(c);
    $('#ents').innerHTML = `<table><tr><th>#</th><th>Driver</th><th>Nationality</th><th>Car</th><th>Livery</th><th></th><th>Strength %</th><th>Aggression %</th></tr>` +
      S.entrants.map((e, i) => `<tr class="${e.player ? 'me' : ''}"><td class="muted">${e.player ? 'YOU' : i}</td>
        <td><input data-k="name" data-i="${i}" value="${esc(e.name)}"></td>
        <td><select data-k="nationality" data-i="${i}">${META.nationalities.map(n => `<option ${n === e.nationality ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
        <td><select data-k="car" data-i="${i}">${S.cars.map(c => `<option value="${esc(c)}" ${c === e.car ? 'selected' : ''}>${esc(carName(c))}</option>`).join('')}</select></td>
        <td><select data-k="skin" data-i="${i}" style="max-width:220px">${(skinCache[e.car] || []).map(s => `<option value="${esc(s.id)}" ${s.id === e.skin ? 'selected' : ''}>${esc(s.number ? '#' + s.number + ' ' : '')}${esc(s.name)}</option>`).join('')}</select></td>
        <td><img class="skinimg" src="${skinImg(e.car, e.skin)}" onerror="this.style.visibility='hidden'"></td>
        <td>${e.player ? '' : `<input type="number" data-k="aiLevel" data-i="${i}" value="${e.aiLevel}">`}</td>
        <td>${e.player ? '' : `<input type="number" data-k="aiAggression" data-i="${i}" value="${e.aiAggression}">`}</td></tr>`).join('') + '</table>';
  }
  $('#ents').onchange = async (e) => {
    const k = e.target.dataset.k; if (!k) return; const en = S.entrants[+e.target.dataset.i];
    en[k] = (k === 'aiLevel' || k === 'aiAggression') ? +e.target.value : e.target.value;
    if (k === 'car') { const l = await skins(en.car); en.skin = l.length ? l[0].id : ''; }
    if (k === 'skin') { const s = (skinCache[en.car] || []).find(x => x.id === en.skin); en.number = s ? s.number : ''; }
    if (k === 'car' || k === 'skin') drawEnts();
  };

  // --- rules
  $('#preset').onchange = () => {
    const p = META.presets[$('#preset').value]; if (!p) return;
    $('#pts').value = p.points.join(', '); $('#fl').value = p.fastestLap; $('#pole').value = p.pole; $('#fl10').value = p.fastestLapTop10 ? '1' : '0';
  };
  $('#pts').oninput = () => { $('#preset').value = 'custom'; };

  // Opened from the Lap Matcher: its car, the closest-pace AI cars and its track.
  if (params.get('car')) {
    const ids = [params.get('car')].concat((params.get('field') || '').split(',')).filter(id => id && CONTENT.cars.some(c => c.id === id));
    S.cars = ids.filter((id, i) => ids.indexOf(id) === i);
    S.playerSkin = params.get('skin') || '';
    if (params.get('opp')) $('#ai-n').value = Math.max(1, Math.min(59, +params.get('opp')));
    const t = CONTENT.tracks.find(x => x.id === params.get('track') && x.layout === (params.get('layout') || ''));
    if (t) S.rounds.push({ track: t.id, layout: t.layout, trackName: t.name, pitboxes: t.pitboxes, laps: 10, weather: 'clear', timeOfDay: 840, temperature: 22 });
    $('#n-name').value = carName(S.cars[0]) + ' Championship';
    drawCars(); drawRounds(); pitNote();
    if (S.cars.length) generate();
    toast(S.cars.length > 1 ? 'Field from the Lap Matcher: ' + (S.cars.length - 1) + ' closest-pace cars. Add the rest of the calendar.' : 'Car from the Lap Matcher. Add the calendar.');
  }

  $('#create').onclick = async () => {
    const body = {
      name: $('#n-name').value.trim(),
      rounds: S.rounds,
      entrants: S.entrants,
      rules: {
        preset: $('#preset').value, points: $('#pts').value.split(/[,\s]+/).filter(Boolean).map(Number),
        fastestLap: +$('#fl').value || 0, fastestLapTop10: $('#fl10').value === '1', pole: +$('#pole').value || 0,
        practiceMinutes: +$('#prac').value || 0, qualifyingMinutes: +$('#quali').value || 0, timeMult: +$('#tmult').value || 1,
        penalties: $('#pen').value === '1', jumpStart: 1,
      },
    };
    if (!body.name) return toast('Give the championship a name.', true);
    if (!S.entrants.length) return toast('Pick a car and generate the drivers.', true);
    if (S.entrants.length > maxGrid()) return toast('Too many cars for the smallest pit lane (' + maxGrid() + ').', true);
    try { const c = await api('api/champs', { method: 'POST', body }); location.hash = '#/c/' + c.id; } catch (e) { toast(e.message, true); }
  };
}

// ---------- championship ----------
async function viewChamp(id, tab) {
  if (!CONTENT) CONTENT = await api('api/content');
  const c = await api('api/champs/' + id);
  tab = tab || 'standings';
  const done = c.rounds.filter(r => r.result).length;
  const next = c.rounds.findIndex(r => !r.result);
  const me = c.standings.find(s => s.id === c.entrants[0].id);
  const leader = c.standings[0];
  const finished = next < 0;
  const ent = {}; c.entrants.forEach(e => { ent[e.id] = e; });
  const running = STATUS.race && STATUS.race.state === 'running' && STATUS.race.champId === c.id;
  const clinched = done > 0 && !finished && c.standings[1] && leader.points - c.standings[1].points > c.maxRemaining;

  let html = `<div class="row" style="justify-content:space-between"><div><div class="kicker">${finished ? 'Championship finished' : 'Round ' + (next + 1) + ' of ' + c.rounds.length}</div><h1>${esc(c.name)}</h1></div>
    <div class="stats">
      <div class="stat"><div class="v">${done ? 'P' + me.rank : '–'}</div><div class="k">Your position</div></div>
      <div class="stat"><div class="v">${me.points}</div><div class="k">Your points</div></div>
      <div class="stat"><div class="v">${done ? esc(leader.name) : '–'}</div><div class="k">Leader${done ? ' · ' + leader.points + ' pts' : ''}</div></div>
      <div class="stat"><div class="v">${done}/${c.rounds.length}</div><div class="k">Races done</div></div></div></div>`;

  if (c.pending) {
    const pr = c.pending.result.rows;
    html += `<div class="banner warn"><b>Round ${c.pending.round + 1} wasn't finished.</b> The leader did ${c.pending.leaderLaps} of ${c.pending.result.raceLaps} laps.
      When a race is quit early AC guesses the order, so it may not be fair. Winner on AC's list: <b>${esc(ent[pr[0].id].name)}</b>, you: <b>P${(pr.find(r => r.id === c.entrants[0].id) || {}).position}</b>.
      <div class="row" style="margin-top:10px"><button class="primary" id="discard">Throw away and race again</button><button id="accept">Keep this result anyway</button></div></div>`;
  }
  if (STATUS.race && STATUS.race.champId === c.id && STATUS.race.state === 'finished' && STATUS.race.message && !['saved', 'incomplete'].includes(STATUS.race.message)) {
    html += STATUS.race.noRace ? `<div class="banner warn">${esc(STATUS.race.message)}</div>`
      : `<div class="banner err">${esc(STATUS.race.message)} <button class="small" id="import">Load the last AC result</button></div>`;
  }
  if (finished) {
    const p = c.standings.slice(0, 3);
    html += `<div class="panel"><h2>🏆 Champion: ${flag(ent[p[0].id].nationality)} ${esc(p[0].name)}</h2><div class="podium">
      ${[1, 0, 2].map(i => p[i] ? `<div class="p${i + 1}"><div style="font-size:22px;font-weight:800">${i + 1}</div><div>${flag(ent[p[i].id].nationality)} ${esc(p[i].name)}</div><div class="muted">${p[i].points} pts</div></div>` : '<div></div>').join('')}
      </div>${me.rank > 3 ? `<div class="muted">You finished P${me.rank} with ${me.points} points.</div>` : ''}</div>`;
  } else if (!c.pending) {
    const r = c.rounds[next];
    html += `<div class="panel hero"><img src="${trackImg(r.track, r.layout)}" onerror="this.style.visibility='hidden'"><div>
      <div class="kicker">Next race · Round ${next + 1}</div><h1>${esc(r.trackName)}</h1>
      <div class="muted">${r.laps} laps · ${weatherLabel(r.weather)} · ${fmtClock(r.timeOfDay == null ? 840 : r.timeOfDay)} · ${r.temperature}°C · ${c.entrants.length} cars${c.rules.qualifyingMinutes ? ' · ' + c.rules.qualifyingMinutes + ' min qualifying' : ''}</div>
      ${clinched ? `<div class="banner info" style="margin-top:10px">${esc(leader.name)} has already won the title.</div>` : ''}
      <div id="race-box" style="margin-top:16px">${running ? raceRunningHtml() : `<button class="primary big" id="go">▶ Start race</button>
        ${STATUS.steamRunning === false ? '<div class="muted" style="margin-top:8px">Steam isn\'t running; start it first.</div>' : ''}`}
      </div></div></div>`;
  }

  const tabs = [['standings', 'Standings'], ['results', 'Race results'], ['calendar', 'Calendar'], ['drivers', 'Drivers'], ['settings', 'Settings']];
  html += '<div class="tabs">' + tabs.map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('') + '</div><div id="tab"></div>';
  app.innerHTML = html;
  app.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => { location.hash = '#/c/' + c.id + '/' + b.dataset.tab; }; });

  const act = async (path, msg) => { try { await api('api/champs/' + c.id + '/rounds/' + path, { method: 'POST' }); if (msg) toast(msg); route(); } catch (e) { toast(e.message, true); } };
  if ($('#go')) $('#go').onclick = async () => {
    $('#go').disabled = true;
    try { await api('api/champs/' + c.id + '/rounds/' + next + '/launch', { method: 'POST' }); await pollStatus(); $('#race-box').innerHTML = raceRunningHtml(); watchRace(c.id); }
    catch (e) { toast(e.message, true); $('#go').disabled = false; }
  };
  if ($('#discard')) $('#discard').onclick = () => act(c.pending.round + '/discard', 'Result thrown away. Race it again.');
  if ($('#accept')) $('#accept').onclick = () => act(c.pending.round + '/accept', 'Result kept.');
  if ($('#import')) $('#import').onclick = () => act(next + '/import', 'Result loaded.');
  if (running) watchRace(c.id);

  const T = $('#tab');
  if (tab === 'standings') T.innerHTML = standingsHtml(c, ent) + chartHtml(c, ent);
  if (tab === 'results') { T.innerHTML = resultsHtml(c, ent); T.onclick = (e) => { const b = e.target.closest('[data-reset]'); if (b && confirm('Clear the result of round ' + (+b.dataset.reset + 1) + '? Its points are removed and you can race it again.')) act(b.dataset.reset + '/reset', 'Round cleared.'); }; }
  if (tab === 'calendar') T.innerHTML = calendarHtml(c, ent);
  if (tab === 'drivers') T.innerHTML = driversHtml(c);
  if (tab === 'settings') settingsTab(c, T);
}

function raceRunningHtml() {
  return '<div class="banner info"><span class="spinner"></span><b>Race in progress.</b> Drive the race in Assetto Corsa. When you finish and close the game, the result and points appear here by themselves.</div>';
}
function watchRace(id) {
  let wasRunning = true;
  pollStatus.onChange = (st) => {
    const r = st.race;
    if (!r || r.champId !== id) return;
    if (wasRunning && r.state === 'finished') {
      wasRunning = false; pollStatus.onChange = null;
      if (r.message === 'saved') toast('Result saved. Standings updated.');
      if (location.hash.includes('/c/' + id)) { location.hash = '#/c/' + id + '/results'; route(); }
    }
  };
}

function cellHtml(pr) {
  if (!pr) return '<span class="cell cx">·</span>';
  const cls = pr.position <= 3 ? 'c' + pr.position : pr.points > 0 ? 'cp' : 'cn';
  return `<span class="cell ${cls} ${pr.fastestLap ? 'fl' : ''} ${pr.pole ? 'polemark' : ''}" title="${ord(pr.position)} · ${pr.points} pts${pr.fastestLap ? ' · fastest lap' : ''}${pr.pole ? ' · pole' : ''}">${pr.position}</span>`;
}

function standingsHtml(c, ent) {
  const doneIdx = c.rounds.map((r, i) => r.result ? i : -1).filter(i => i >= 0);
  // Position change since the previous round.
  let prevRank = {};
  if (doneIdx.length > 1) {
    const before = Object.assign({}, c, { rounds: c.rounds.map((r, i) => i === doneIdx[doneIdx.length - 1] ? Object.assign({}, r, { result: null }) : r) });
    standingsLocal(before).forEach(s => { prevRank[s.id] = s.rank; });
  }
  return `<div class="panel scroll"><table><tr><th class="pos">Pos</th><th></th><th>Driver</th><th>Car</th><th class="num">Pts</th><th class="num">Gap</th><th class="num">Wins</th><th class="num">Podiums</th>
    ${c.rounds.map((r, i) => `<th title="${esc(r.trackName)}" style="text-align:center">R${i + 1}</th>`).join('')}</tr>` +
    c.standings.map(s => {
      const e = ent[s.id]; const pr = prevRank[s.id];
      const chg = pr ? (pr > s.rank ? `<span class="up">▲${pr - s.rank}</span>` : pr < s.rank ? `<span class="down">▼${s.rank - pr}</span>` : '<span class="muted">–</span>') : '';
      return `<tr class="${e.player ? 'me' : ''}"><td class="pos">${s.rank}</td><td class="chg">${chg}</td>
        <td>${flag(e.nationality)} <b>${esc(e.name)}</b>${e.player ? ' <span class="muted">(you)</span>' : ''}</td>
        <td class="muted">${e.number ? '#' + esc(e.number) + ' ' : ''}${esc(carName(e.car))}</td>
        <td class="num pts">${s.points}</td><td class="num muted">${s.rank === 1 || !s.gap ? '' : '-' + s.gap}</td><td class="num">${s.wins}</td><td class="num">${s.podiums}</td>
        ${c.rounds.map((r, i) => `<td style="text-align:center">${cellHtml(s.perRound[i])}</td>`).join('')}</tr>`;
    }).join('') + `</table>
    <div class="legend"><span><span class="cell c1">1</span> win</span><span><span class="cell c2">2</span><span class="cell c3">3</span> podium</span><span><span class="cell cp">7</span> points</span><span><span class="cell cn">14</span> no points</span><span><span class="cell cp fl">4</span> fastest lap</span>${c.rules.pole ? '<span><span class="cell cp polemark">1</span> pole</span>' : ''}<span>Points: ${c.rules.points.join('-')}${c.rules.fastestLap ? ' · +' + c.rules.fastestLap + ' fastest lap' : ''}${c.rules.pole ? ' · +' + c.rules.pole + ' pole' : ''}</span></div></div>`;
}

// Same ordering as the server (points, then countback).
function standingsLocal(c) {
  const map = {}; c.entrants.forEach(e => { map[e.id] = { id: e.id, points: 0, finishes: [] }; });
  c.rounds.forEach(r => { if (r.result) r.result.rows.forEach(x => { if (map[x.id]) { map[x.id].points += x.points; map[x.id].finishes.push(x.position); } }); });
  const n = c.entrants.length; const cb = s => { const a = new Array(n + 1).fill(0); s.finishes.forEach(p => a[p]++); return a; };
  const l = Object.values(map).sort((a, b) => { if (b.points !== a.points) return b.points - a.points; const x = cb(a), y = cb(b); for (let p = 1; p <= n; p++) if (y[p] !== x[p]) return y[p] - x[p]; return 0; });
  l.forEach((s, i) => { s.rank = i + 1; }); return l;
}

function chartHtml(c, ent) {
  const idx = c.rounds.map((r, i) => r.result ? i : -1).filter(i => i >= 0);
  if (idx.length < 2) return '';
  const show = c.standings.slice(0, 8).map(s => s.id); if (!show.includes(c.entrants[0].id)) show.push(c.entrants[0].id);
  const W = 900, H = 300, L = 40, R = 150, Tp = 14, B = 28;
  const max = Math.max(1, ...c.standings.map(s => s.points));
  const x = (k) => L + (W - L - R) * (k / (idx.length - 1)); const y = (v) => Tp + (H - Tp - B) * (1 - v / max);
  const colors = ['#e10600', '#3b82f6', '#2fbf71', '#f5a524', '#9b5cf6', '#06b6d4', '#ec4899', '#a3a3a3', '#ffffff'];
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%">`;
  for (let g = 0; g <= 4; g++) { const v = Math.round(max * g / 4); svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#262b35"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`; }
  idx.forEach((ri, k) => { svg += `<text x="${x(k)}" y="${H - 8}" text-anchor="middle">R${ri + 1}</text>`; });
  const labels = [];
  show.forEach((id, n) => {
    const s = c.standings.find(z => z.id === id); const e = ent[id];
    const col = e.player ? '#ffffff' : colors[n % 8];
    const pts = idx.map((ri, k) => [x(k), y(s.progression[ri] || 0)]);
    svg += `<polyline fill="none" stroke="${col}" stroke-width="${e.player ? 3 : 2}" ${e.player ? 'stroke-dasharray="6 3"' : ''} points="${pts.map(p => p.join(',')).join(' ')}"/>`;
    labels.push({ y: pts[pts.length - 1][1], t: e.name.split(' ').slice(-1)[0] + ' ' + s.points, col });
  });
  labels.sort((a, b) => a.y - b.y); for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 13) labels[i].y = labels[i - 1].y + 13;
  labels.forEach(l => { svg += `<text x="${W - R + 8}" y="${l.y + 4}" style="fill:${l.col}">${esc(l.t)}</text>`; });
  return `<div class="panel"><h2>Points over the season</h2>${svg}</svg></div>`;
}

function resultsHtml(c, ent) {
  const done = c.rounds.map((r, i) => [r, i]).filter(([r]) => r.result).reverse();
  if (!done.length) return '<div class="panel muted">No races yet.</div>';
  return done.map(([r, i]) => {
    const rows = r.result.rows; const lead = rows[0];
    return `<div class="panel"><div class="row" style="justify-content:space-between"><h2>Round ${i + 1} · ${esc(r.trackName)}</h2>
      <span class="muted">${r.result.raceLaps} laps${r.result.complete ? '' : ' · <span style="color:var(--warn)">unfinished, kept</span>'} <button class="small danger" data-reset="${i}">Clear result</button></span></div>
      <div class="scroll"><table><tr><th class="pos">Pos</th><th>Driver</th><th>Car</th><th class="num">Laps</th><th class="num">Time / gap</th><th class="num">Best lap</th><th class="num">Points</th></tr>` +
      rows.map(x => {
        const e = ent[x.id];
        const gap = x.position === 1 ? fmtTime(x.totalTime) : x.laps < lead.laps ? '+' + (lead.laps - x.laps) + ' lap' + (lead.laps - x.laps > 1 ? 's' : '') : '+' + ((x.totalTime - lead.totalTime) / 1000).toFixed(3) + 's';
        return `<tr class="${e.player ? 'me' : ''}"><td class="pos">${cellHtml({ position: x.position, points: x.points, fastestLap: false })}</td>
          <td>${flag(e.nationality)} <b>${esc(e.name)}</b>${x.pole ? ' <span class="muted">(pole)</span>' : ''}</td><td class="muted">${e.number ? '#' + esc(e.number) + ' ' : ''}${esc(carName(e.car))}</td>
          <td class="num">${x.laps}</td><td class="num">${gap}</td><td class="num" style="${x.fastestLap ? 'color:var(--purple);font-weight:700' : ''}">${fmtTime(x.bestLap)}</td><td class="num pts">${x.points ? '+' + x.points : ''}</td></tr>`;
      }).join('') + '</table></div></div>';
  }).join('');
}

function calendarHtml(c, ent) {
  return '<div class="panel">' + c.rounds.map((r, i) => {
    const w = r.result ? r.result.rows[0] : null; const me = r.result ? r.result.rows.find(x => x.id === c.entrants[0].id) : null;
    return `<div class="round-row"><div class="rn">${i + 1}</div><img src="${trackImg(r.track, r.layout)}" onerror="this.style.visibility='hidden'">
      <div><b>${esc(r.trackName)}</b><div class="muted">${r.laps} laps · ${weatherLabel(r.weather)} · ${fmtClock(r.timeOfDay == null ? 840 : r.timeOfDay)} · ${r.temperature}°C</div></div>
      <div>${w ? `Winner: <b>${flag(ent[w.id].nationality)} ${esc(ent[w.id].name)}</b><div class="muted">You: ${ord(me.position)} · +${me.points} pts</div>` : '<span class="muted">Not raced</span>'}</div></div>`;
  }).join('') + '</div>';
}

function driversHtml(c) {
  return `<div class="panel scroll"><table><tr><th>Driver</th><th>Nationality</th><th>Car</th><th>Livery</th><th class="num">Strength</th><th class="num">Aggression</th></tr>` +
    c.entrants.map(e => `<tr class="${e.player ? 'me' : ''}"><td>${flag(e.nationality)} <b>${esc(e.name)}</b>${e.player ? ' (you)' : ''}</td><td>${esc(e.nationality)}</td>
      <td>${esc(carName(e.car))}</td><td><img class="skinimg" src="${skinImg(e.car, e.skin)}" onerror="this.style.visibility='hidden'"> ${e.number ? '#' + esc(e.number) : ''}</td>
      <td class="num">${e.player ? '' : e.aiLevel + '%'}</td><td class="num">${e.player ? '' : e.aiAggression + '%'}</td></tr>`).join('') + '</table></div>';
}

function settingsTab(c, T) {
  T.innerHTML = `<div class="panel"><h2>Championship</h2><div class="row">
      <label class="f" style="flex:1">Name<input id="s-name" class="wide" value="${esc(c.name)}"></label></div></div>
    <div class="panel"><h2>Points</h2><div class="row">
      <label class="f" style="flex:1">Points for 1st, 2nd, 3rd…<input id="s-pts" class="wide" value="${c.rules.points.join(', ')}"></label>
      <label class="f">Fastest lap bonus<input id="s-fl" type="number" value="${c.rules.fastestLap || 0}"></label>
      <label class="f">…only in top 10<select id="s-fl10"><option value="1" ${c.rules.fastestLapTop10 ? 'selected' : ''}>Yes</option><option value="0" ${c.rules.fastestLapTop10 ? '' : 'selected'}>No</option></select></label>
      <label class="f">Pole bonus<input id="s-pole" type="number" value="${c.rules.pole || 0}"></label>
      <label class="f">Qualifying min<input id="s-q" type="number" value="${c.rules.qualifyingMinutes || 0}"></label>
      <label class="f">Time speed ×<input id="s-tm" type="number" value="${c.rules.timeMult || 1}"></label></div>
      <div class="muted" style="font-size:12px;margin-top:6px">Changing points re-scores the races already run.</div></div>
    <div class="panel"><h2>Upcoming rounds</h2>${c.rounds.map((r, i) => r.result ? '' : `<div class="row" style="margin-bottom:8px"><b style="width:260px">R${i + 1} ${esc(r.trackName)}</b>
      <label class="f">Laps<input type="number" data-r="${i}" data-k="laps" value="${r.laps}"></label>
      <label class="f">Weather<select data-r="${i}" data-k="weather">${META.weather.map(w => `<option value="${w.id}" ${w.id === r.weather ? 'selected' : ''}>${w.label}</option>`).join('')}</select></label>
      <label class="f">Time<input type="time" data-r="${i}" data-k="timeOfDay" value="${fmtClock(r.timeOfDay == null ? 840 : r.timeOfDay)}"></label>
      <label class="f">Temp °C<input type="number" data-r="${i}" data-k="temperature" value="${r.temperature}"></label></div>`).join('')}</div>
    <div class="panel"><h2>Drivers</h2><table><tr><th>Name</th><th>Nationality</th><th>Strength %</th><th>Aggression %</th></tr>${c.entrants.map((e, i) => `<tr class="${e.player ? 'me' : ''}">
      <td><input data-e="${i}" data-k="name" value="${esc(e.name)}"></td><td><select data-e="${i}" data-k="nationality">${META.nationalities.map(n => `<option ${n === e.nationality ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
      <td>${e.player ? '' : `<input type="number" data-e="${i}" data-k="aiLevel" value="${e.aiLevel}">`}</td><td>${e.player ? '' : `<input type="number" data-e="${i}" data-k="aiAggression" value="${e.aiAggression}">`}</td></tr>`).join('')}</table></div>
    <div class="row" style="justify-content:space-between"><button class="danger" id="s-del">Delete championship</button><button class="primary big" id="s-save">Save changes</button></div>`;
  $('#s-save').onclick = async () => {
    const rounds = c.rounds.map(r => ({ laps: r.laps, weather: r.weather, timeOfDay: r.timeOfDay, temperature: r.temperature }));
    T.querySelectorAll('[data-r]').forEach(el => { const r = rounds[+el.dataset.r]; const k = el.dataset.k; r[k] = k === 'weather' ? el.value : k === 'timeOfDay' ? (() => { const [h, m] = el.value.split(':').map(Number); return h * 60 + m; })() : +el.value; });
    const entrants = c.entrants.map(e => ({ name: e.name, nationality: e.nationality, aiLevel: e.aiLevel, aiAggression: e.aiAggression }));
    T.querySelectorAll('[data-e]').forEach(el => { const e = entrants[+el.dataset.e]; const k = el.dataset.k; e[k] = (k === 'aiLevel' || k === 'aiAggression') ? +el.value : el.value; });
    const rules = Object.assign({}, c.rules, { points: $('#s-pts').value.split(/[,\s]+/).filter(Boolean).map(Number), fastestLap: +$('#s-fl').value || 0, fastestLapTop10: $('#s-fl10').value === '1',
      pole: +$('#s-pole').value || 0, qualifyingMinutes: +$('#s-q').value || 0, timeMult: +$('#s-tm').value || 1 });
    try { await api('api/champs/' + c.id, { method: 'PUT', body: { name: $('#s-name').value, rules, rounds, entrants } }); toast('Saved.'); route(); } catch (e) { toast(e.message, true); }
  };
  $('#s-del').onclick = async () => { if (!confirm('Delete "' + c.name + '"? (The file is kept as .deleted in the data folder.)')) return; await api('api/champs/' + c.id, { method: 'DELETE' }); location.hash = '#/'; };
}

pollStatus().then(route);
