// Tracks: list with each layout's details (ui_track.json), its pictures, and its AI racing line for the 3D ribbon.
// Routes: /api/tracks, /track-img?track&layout&kind=preview|outline, /api/track-line?track&layout
const fs = require('fs'), path = require('path');

module.exports = function makeTracks({ AC_ROOT, send }) {
  const TRACKS = path.join(AC_ROOT, 'content', 'tracks');
  const safe = s => path.basename(String(s || ''));

  // ui_track.json files are often not strict JSON (tabs, stray characters, trailing commas), so fields fall back to patterns.
  function readUi(file) {
    let txt; try { txt = fs.readFileSync(file, 'utf8').replace(/^﻿/, ''); } catch { return null; }
    let j = null;
    try { j = JSON.parse(txt.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*([}\]])/g, '$1')); } catch {}
    const get = k => { if (j && j[k] != null) return j[k]; const m = txt.match(new RegExp('"' + k + '"\\s*:\\s*"([^"]*)"', 'i')); return m ? m[1] : null; };
    const tags = j && Array.isArray(j.tags) ? j.tags : ((txt.match(/"tags"\s*:\s*\[([^\]]*)\]/i) || [])[1] || '').split(',').map(s => s.replace(/["\s]/g, '')).filter(Boolean);
    const num = v => { const m = String(v || '').replace(',', '.').match(/\d+(\.\d+)?/); return m ? +m[0] : null; }; // first number: '9-12' -> 9
    const clean = s => s == null ? '' : String(s).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
    let length = num(get('length'));
    if (length && length < 100) length *= 1000; // some mods give km
    return { name: clean(get('name')), description: clean(get('description')), country: clean(get('country')), city: clean(get('city')),
      length, width: num(get('width')), pitboxes: num(get('pitboxes')), run: clean(get('run')), tags: tags.map(clean).filter(Boolean).slice(0, 8), year: num(get('year')) };
  }

  let list = null;
  function scan() {
    const out = [];
    for (const id of fs.readdirSync(TRACKS)) {
      const ui = path.join(TRACKS, id, 'ui');
      let entries; try { entries = fs.readdirSync(ui, { withFileTypes: true }); } catch { continue; }
      const layouts = [];
      const add = (layout, dir) => {
        const info = readUi(path.join(dir, 'ui_track.json')); if (!info) return;
        const ai = path.join(TRACKS, id, layout, 'ai', 'fast_lane.ai');
        layouts.push({ layout, ...info, name: info.name || (id + (layout ? ' ' + layout : '')),
          hasLine: fs.existsSync(ai), hasPreview: fs.existsSync(path.join(dir, 'preview.png')), hasOutline: fs.existsSync(path.join(dir, 'outline.png')) });
      };
      if (entries.some(e => e.isFile() && e.name.toLowerCase() === 'ui_track.json')) add('', ui);
      for (const e of entries) if (e.isDirectory() && fs.existsSync(path.join(ui, e.name, 'ui_track.json'))) add(e.name, path.join(ui, e.name));
      // The main layout first: the default one, else the one named like the track (ks_nordschleife -> nordschleife).
      const base = id.replace(/^ks_/i, '').toLowerCase(), mi = layouts.findIndex(l => l.layout.toLowerCase() === base);
      if (!layouts.some(l => !l.layout) && mi > 0) layouts.unshift(layouts.splice(mi, 1)[0]);
      if (layouts.length) out.push({ id, name: layouts[0].name, layouts });
    }
    out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    return out;
  }
  const tracks = () => list || (list = scan());

  // AI racing line (ai/fast_lane.ai, version 7): 4-int header, then per point x, y, z, distance, id (20 bytes);
  // then an int count and per point 18 floats: speed, gas, brake, latG, radius, side left, side right, camber, ...
  const lineCache = new Map();
  function readLine(file, maxPts) {
    const b = fs.readFileSync(file), n = b.readInt32LE(4);
    if (n < 10 || 16 + n * 20 > b.length) throw new Error('unreadable racing line');
    const extraAt = 16 + n * 20 + 4, hasExtra = b.length >= extraAt + n * 72 && b.readInt32LE(extraAt - 4) === n;
    const step = Math.max(1, Math.ceil(n / maxPts)), pts = [], speed = [], wl = [], wr = [];
    for (let i = 0; i < n; i += step) {
      const o = 16 + i * 20;
      pts.push(+b.readFloatLE(o).toFixed(2), +b.readFloatLE(o + 4).toFixed(2), +b.readFloatLE(o + 8).toFixed(2));
      if (hasExtra) { const e = extraAt + i * 72; speed.push(+(b.readFloatLE(e) * 3.6).toFixed(1)); wl.push(+b.readFloatLE(e + 20).toFixed(2)); wr.push(+b.readFloatLE(e + 24).toFixed(2)); }
    }
    return { pts, speed: hasExtra ? speed : null, wl: hasExtra ? wl : null, wr: hasExtra ? wr : null };
  }
  function trackLine(id, layout) {
    const key = id + '|' + layout;
    if (lineCache.has(key)) return lineCache.get(key);
    const dir = path.join(TRACKS, id, layout, 'ai');
    const main = readLine(path.join(dir, 'fast_lane.ai'), 3000);
    let pit = null; try { pit = readLine(path.join(dir, 'pit_lane.ai'), 600).pts; } catch {}
    const out = { ...main, pit };
    lineCache.set(key, out); if (lineCache.size > 40) lineCache.delete(lineCache.keys().next().value);
    return out;
  }

  handle.warm = () => { tracks(); }; // read the track list ahead of the first request
  return handle;
  function handle(u, res) {
    if (u.pathname === '/api/tracks') return send(res, 200, 'application/json', JSON.stringify(tracks()));
    if (u.pathname === '/api/tracks-rescan') { list = null; return send(res, 200, 'application/json', JSON.stringify({ count: tracks().length })); }
    const id = safe(u.searchParams.get('track')), layout = safe(u.searchParams.get('layout'));
    if (!id || !tracks().some(t => t.id === id)) return send(res, 404, 'text/plain', '');
    if (u.pathname === '/track-img') {
      const kind = u.searchParams.get('kind') === 'outline' ? 'outline.png' : 'preview.png';
      const f = path.join(TRACKS, id, 'ui', layout, kind);
      if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); return res.end(fs.readFileSync(f)); } // pictures can be cached
      return send(res, 404, 'text/plain', '');
    }
    if (u.pathname === '/api/track-line') {
      try { return send(res, 200, 'application/json', JSON.stringify(trackLine(id, layout))); }
      catch (e) { return send(res, 422, 'application/json', JSON.stringify({ error: 'No racing line for this layout' })); }
    }
    return send(res, 404, 'text/plain', '');
  };
};
