// AC Lap Matcher: pick a car, see which installed cars should lap within ±N% of it.
// Pace is estimated from each car's ui_car.json (power-to-weight, car type, age).
// No dependencies: run with `node server.js`, then it opens http://localhost:4317
const fs = require('fs'), path = require('path'), http = require('http'), { exec, execFile } = require('child_process');

const AC_ROOT = process.env.AC_ROOT || 'D:/SteamLibrary/steamapps/common/assettocorsa';
const CARS = path.join(AC_ROOT, 'content', 'cars');
const PORT = +process.env.PORT || 4317;

// Coefficients fitted (robust regression) on this PC's personalbest.ini:
// log(lapTime) difference = sum(coef * feature difference)
const COEF = { logPw: 0.157, open: -0.089, proto: -0.076, race: -0.070, drift: 0.0, age: 0.133 };

const num = s => { const x = parseFloat(String(s || '').replace(/[^\d.,]/g, '').replace(',', '.')); return isFinite(x) ? x : NaN; };
const field = (t, k) => {
  const r = new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"', 'i').exec(t);
  return r ? r[1].replace(/\\(["\\/])/g, '$1').replace(/\\[nrt]/g, ' ').trim() : '';
};

function readCar(id) {
  const f = path.join(CARS, id, 'ui', 'ui_car.json');
  if (!fs.existsSync(f)) return null;
  let t = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
  const name = field(t, 'name') || id;
  const brand = field(t, 'brand');
  const cls = field(t, 'class');
  const tags = (((/"tags"\s*:\s*\[([^\]]*)\]/i.exec(t)) || [, ''])[1].match(/"([^"]*)"/g) || []).map(s => s.slice(1, -1));
  const year = parseInt(((/"year"\s*:\s*"?(\d{4})/i.exec(t)) || [, ''])[1]) || null;
  const bhp = num(field(t, 'bhp')), kg = num(field(t, 'weight'));
  const all = (tags.join(' ') + ' ' + cls + ' ' + name).toLowerCase();
  const open = /open.?wheel|formula|\bf1\b|\bf2\b|\bf3\b|indy|single.?seater/.test(all);
  const proto = !open && /lmp|lmh|lmdh|prototype|gtp|group c|dpi|hypercar/.test(all);
  const race = !open && !proto && (/race/.test(cls.toLowerCase()) || /slick|gt3|gt2|gte|gt4|gt1|dtm|touring|tcr|cup|btcc|nascar|rally/.test(all));
  const drift = /drift/.test(all);
  const type = open ? 'Open wheel' : proto ? 'Prototype' : race ? 'Race' : 'Road';
  let pace = null, problem = null;
  const pw = kg / bhp;
  if (!(bhp > 20 && kg > 200)) problem = 'Missing power or weight';
  else if (pw < 0.8 || pw > 25) problem = `Specs look wrong (${Math.round(bhp)} bhp, ${Math.round(kg)} kg)`;
  else {
    const age = year ? Math.max(0, Math.min(1, (2020 - year) / 60)) : 0.3;
    pace = Math.exp(COEF.logPw * Math.log(pw) + COEF.open * open + COEF.proto * proto + COEF.race * race + COEF.drift * drift + COEF.age * age);
  }
  let skin = null;
  try { skin = fs.readdirSync(path.join(CARS, id, 'skins')).find(s => fs.existsSync(path.join(CARS, id, 'skins', s, 'preview.jpg'))) || null; } catch {}
  return { id, name, brand, cls, tags, year, bhp: isFinite(bhp) ? Math.round(bhp) : null, kg: isFinite(kg) ? Math.round(kg) : null,
    pw: isFinite(pw) ? +pw.toFixed(2) : null, type, kunos: /^ks_/i.test(id), pace, problem, skin };
}

let cars = [];
function scan() {
  const t0 = Date.now();
  cars = fs.readdirSync(CARS, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => { try { return readCar(d.name); } catch { return null; } }).filter(Boolean);
  cars.sort((a, b) => a.name.localeCompare(b.name));
  console.log(`Loaded ${cars.length} cars in ${Date.now() - t0} ms (${cars.filter(c => c.pace).length} with usable specs)`);
}
// (the cars are read right after the server starts listening, so the window can open sooner)

// ---- Content Manager: write a Single > Race Weekend preset ----
const CM_PRESETS = path.join(process.env.LOCALAPPDATA || '', 'AcTools Content Manager', 'Presets', 'Quick Drive');
const PRESET_NAME = 'Lap Matcher';
const WEEKEND = '/Pages/Drive/QuickDrive_Weekend.xaml';

// Use the newest Race Weekend preset (other than ours) as the template, so track, weather,
// assists, session lengths and AI levels stay the way the user likes them.
function templatePreset() {
  let best = null;
  try {
    for (const f of fs.readdirSync(CM_PRESETS)) {
      if (!f.endsWith('.cmpreset') || f === PRESET_NAME + '.cmpreset') continue;
      const p = path.join(CM_PRESETS, f);
      try {
        const j = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (j.Mode !== WEEKEND) continue;
        const t = fs.statSync(p).mtimeMs;
        if (!best || t > best.t) best = { j, t, name: f };
      } catch {}
    }
  } catch {}
  return best;
}

function writePreset({ carId, carIds, opponents, track }) {
  if (!carId || !byIdServer()[carId]) throw new Error('Unknown selected car');
  carIds = (carIds || []).filter(id => byIdServer()[id] && id !== carId);
  if (!carIds.length) throw new Error('No candidate cars to send');
  const tpl = templatePreset();
  const preset = tpl ? tpl.j : { Mode: WEEKEND };
  let mode = {};
  try { mode = JSON.parse(preset.ModeData || '{}'); } catch {}
  let grid = {};
  try { grid = JSON.parse(mode.RaceGridSerialized || '{}'); } catch {}
  Object.assign(grid, {
    ModeId: 'manual',            // Content Manager's "Manual" candidates list
    FilterValue: null,
    CarIds: carIds,
    OpponentsNumber: Math.max(1, Math.min(+opponents || grid.OpponentsNumber || 19, carIds.length)),
    ShuffleCandidates: grid.ShuffleCandidates ?? true,
  });
  mode = Object.assign({ PracticeLength: 10, QualificationLength: 15, LapsNumber: 10, Penalties: true, JumpStartPenalty: 2, Version: 2 }, mode);
  mode.RaceGridSerialized = JSON.stringify(grid);
  preset.Mode = WEEKEND;
  preset.ModeData = JSON.stringify(mode);
  preset.CarId = carId;
  // The track picked in the Lap Matcher (track, or track/layout); without one the template's track stays.
  if (track && track.id) {
    const id = path.basename(String(track.id)), layout = track.layout ? path.basename(String(track.layout)) : '';
    const tdir = path.join(AC_ROOT, 'content', 'tracks', id);
    if (!fs.existsSync(tdir) || (layout && !fs.existsSync(path.join(tdir, 'ui', layout)))) throw new Error('Unknown track ' + id + (layout ? '/' + layout : ''));
    preset.TrackId = layout ? id + '/' + layout : id;
  }
  fs.mkdirSync(CM_PRESETS, { recursive: true });
  // A new file name per car: Content Manager doesn't reload a preset that's replaced while selected,
  // so each send shows up as a fresh entry. Older Lap Matcher presets are removed to keep the list tidy.
  const carName = byIdServer()[carId].name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || carId;
  const presetName = `${PRESET_NAME} - ${carName}`;
  for (const f of fs.readdirSync(CM_PRESETS))
    if (f.startsWith(PRESET_NAME) && f.endsWith('.cmpreset') && f !== presetName + '.cmpreset') { try { fs.unlinkSync(path.join(CM_PRESETS, f)); } catch {} }
  const file = path.join(CM_PRESETS, presetName + '.cmpreset');
  fs.writeFileSync(file, JSON.stringify(preset));
  return { file, preset: presetName, template: tpl ? tpl.name : null, track: preset.TrackId || null, candidates: carIds.length, opponents: grid.OpponentsNumber };
}
// The skin picked in the Lap Matcher, with the name Content Manager shows for it (ui_skin.json "skinname").
function skinInfo({ carId, skin }) {
  if (!skin || !carId || !byIdServer()[carId]) return null;
  const id = path.basename(String(skin)), dir = path.join(CARS, carId, 'skins', id);
  if (!fs.existsSync(dir)) return null;
  let name = '';
  try { name = field(fs.readFileSync(path.join(dir, 'ui_skin.json'), 'utf8').replace(/^\uFEFF/, ''), 'skinname'); } catch {}
  return { id, name: name || id, carName: byIdServer()[carId].name };
}
const byIdServer = () => Object.fromEntries(cars.map(c => [c.id, c]));

const send = (res, code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };

// --- 3D models for the turntable viewer (only the current car is kept in memory) ---
const { parseKn5, mainKn5, toViewer, parseKsanim } = require('./kn5.js');
const modelCache = new Map();
function getModel(id) {
  if (!cars.some(c => c.id === id)) throw new Error('unknown car');
  if (modelCache.has(id)) { const m = modelCache.get(id); modelCache.delete(id); modelCache.set(id, m); return m; }
  const dir = path.join(CARS, id), file = mainKn5(dir);
  if (!file) throw new Error('this car has no 3D model file');
  let parsed;
  try { parsed = parseKn5(fs.readFileSync(file)); }
  catch (e) { console.log(`3D: can't read ${id}: ${e.message}`); throw new Error("its model file is protected or in a format the viewer can't read. Use Photo instead."); }
  // Mods with CSP-encrypted textures ship 1x1 placeholder images in the model; only the game can unlock the real ones.
  const tiny = parsed.textures.filter(t => t.data.length <= 128).length;
  if (parsed.textures.length >= 5 && tiny / parsed.textures.length > 0.8)
    throw new Error("its textures are locked by the mod author (only the game can open them). Use Photo instead.");
  const v = toViewer(parsed);
  let skins = [];
  try { skins = fs.readdirSync(path.join(dir, 'skins'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch {}
  // Door animations (animations/car_door_L.ksanim etc.), for the open/close doors button.
  const doors = [];
  try {
    for (const f of fs.readdirSync(path.join(dir, 'animations'))) {
      if (!/door/i.test(f) || /lcd|display/i.test(f) || !/\.ksanim$/i.test(f)) continue;
      try { doors.push(...parseKsanim(fs.readFileSync(path.join(dir, 'animations', f)))); } catch {}
    }
  } catch {}
  const m = { json: { ...v.json, file: path.basename(file), skins, doors }, bin: v.bin, textures: new Map(parsed.textures.map(t => [t.name.toLowerCase(), t.data])) };
  modelCache.set(id, m);
  while (modelCache.size > 1) modelCache.delete(modelCache.keys().next().value);
  return m;
}
// Uncompressed DDS (any bit layout: RGB, RGBA, luminance, luminance+alpha) -> PNG, since browsers only take compressed DDS.
// Returns null for compressed DDS, which the browser decodes itself.
const { decodeBC7 } = require('./bc7.js');
function ddsToPng(buf) {
  if (buf.length < 128 || buf.toString('latin1', 0, 4) !== 'DDS ') return null;
  // Newer "DX10" header: turn BC1-3 into the classic DXT header the browser loader knows, and
  // uncompressed 32-bit formats into the equivalent classic header so the code below converts them.
  if (buf.toString('latin1', 84, 88) === 'DX10' && buf.length >= 148) {
    const fmt = buf.readUInt32LE(128);
    const dxt = { 70: 'DXT1', 71: 'DXT1', 72: 'DXT1', 73: 'DXT3', 74: 'DXT3', 75: 'DXT3', 76: 'DXT5', 77: 'DXT5', 78: 'DXT5' }[fmt];
    const out = Buffer.concat([buf.subarray(0, 128), buf.subarray(148)]);
    if (dxt) { out.write(dxt, 84, 'latin1'); return { dds: out }; }
    const rgba = { 27: [0xff, 0xff00, 0xff0000, 0xff000000], 28: [0xff, 0xff00, 0xff0000, 0xff000000], 29: [0xff, 0xff00, 0xff0000, 0xff000000],
      87: [0xff0000, 0xff00, 0xff, 0xff000000], 90: [0xff0000, 0xff00, 0xff, 0xff000000], 91: [0xff0000, 0xff00, 0xff, 0xff000000],
      88: [0xff0000, 0xff00, 0xff, 0], 92: [0xff0000, 0xff00, 0xff, 0], 93: [0xff0000, 0xff00, 0xff, 0] }[fmt];
    if (fmt >= 97 && fmt <= 99) { // BC7: decode on the server, using the first mip level no wider than 2048
      let w = buf.readUInt32LE(16), h = buf.readUInt32LE(12), off = 148;
      const mips = Math.max(1, buf.readUInt32LE(28));
      for (let i = 1; i < mips && Math.max(w, h) > 2048; i++) { off += Math.ceil(w / 4) * Math.ceil(h / 4) * 16; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
      return rgbaToPng(w, h, decodeBC7(buf.subarray(off), w, h));
    }
    if (!rgba) return null;
    out.writeUInt32LE(rgba[3] ? 0x41 : 0x40, 80); out.writeUInt32LE(0, 84); out.writeUInt32LE(32, 88);
    rgba.forEach((m, i) => out.writeUInt32LE(m >>> 0, 92 + i * 4));
    buf = out;
  }
  const h = buf.readUInt32LE(12), w = buf.readUInt32LE(16), pfFlags = buf.readUInt32LE(80), fourcc = buf.readUInt32LE(84);
  if ((pfFlags & 0x4) && fourcc) return null; // compressed (DXT/BC) or exotic float formats
  const bits = buf.readUInt32LE(88), masks = [92, 96, 100, 104].map(o => buf.readUInt32LE(o)), bpp = bits / 8;
  if (![1, 2, 3, 4].includes(bpp) || 128 + w * h * bpp > buf.length) return null;
  const lum = !!(pfFlags & 0x20000), alphaOnly = !!(pfFlags & 0x2) && !(pfFlags & 0x40) && !lum;
  const ch = m => { if (!m) return null; let s = 0; while (!((m >>> s) & 1)) s++; let n = 0; while ((m >>> (s + n)) & 1) n++; return { s, max: 2 ** n - 1 }; };
  const [R, G, B, A] = masks.map(ch);
  const hasA = !!(pfFlags & 0x1) && A;
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = 128 + (y * w + x) * bpp;
      const p = bpp === 1 ? buf[o] : bpp === 2 ? buf.readUInt16LE(o) : bpp === 3 ? buf.readUIntLE(o, 3) : buf.readUInt32LE(o);
      const get = c => c ? Math.round((((p >>> c.s) & c.max) / c.max) * 255) : 0;
      const q = (y * w + x) * 4;
      if (alphaOnly) { rgba[q] = rgba[q + 1] = rgba[q + 2] = 255; rgba[q + 3] = get(A || R); continue; }
      const r = get(R), g = lum ? r : get(G), b = lum ? r : get(B);
      rgba[q] = r; rgba[q + 1] = g; rgba[q + 2] = b; rgba[q + 3] = hasA ? get(A) : 255;
    }
  }
  return rgbaToPng(w, h, rgba);
}
// RGBA pixels -> PNG file.
function rgbaToPng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const crcT = rgbaToPng.crc || (rgbaToPng.crc = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }));
  const crc = b => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', require('zlib').deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
const texCache = new Map(); let texCacheBytes = 0;
const texType = (buf, name) => buf.slice(0, 4).toString('latin1') === 'DDS ' ? 'image/vnd-ms.dds'
  : buf[0] === 0x89 && buf[1] === 0x50 ? 'image/png' : buf[0] === 0xff && buf[1] === 0xd8 ? 'image/jpeg' : 'application/octet-stream';
const trackRoutes = require('./tracks.js')({ AC_ROOT, send });
const champRoutes = require('./championship/routes.js');
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/champ' || u.pathname.startsWith('/champ/')) return champRoutes.route(req, res);
  if (u.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(path.join(__dirname, 'index.html')));
  if (u.pathname === '/trackview.js') return send(res, 200, 'text/javascript; charset=utf-8', fs.readFileSync(path.join(__dirname, 'trackview.js')));
  if (u.pathname === '/api/tracks' || u.pathname === '/api/tracks-rescan' || u.pathname === '/track-img' || u.pathname === '/api/track-line') return trackRoutes(u, res);
  if (u.pathname === '/viewer.js') return send(res, 200, 'text/javascript; charset=utf-8', fs.readFileSync(path.join(__dirname, 'viewer.js')));
  if (u.pathname === '/api/cars') return send(res, 200, 'application/json', JSON.stringify(cars));
  if (u.pathname === '/api/rescan') { scan(); return send(res, 200, 'application/json', JSON.stringify({ count: cars.length })); }
  if (u.pathname === '/img') {
    const c = cars.find(c => c.id === u.searchParams.get('car'));
    if (c && c.skin) { const f = path.join(CARS, c.id, 'skins', c.skin, 'preview.jpg'); if (fs.existsSync(f)) return send(res, 200, 'image/jpeg', fs.readFileSync(f)); }
    return send(res, 404, 'text/plain', '');
  }
  if (u.pathname === '/api/model' || u.pathname === '/api/model-bin') {
    try {
      const m = getModel(u.searchParams.get('car'));
      return u.pathname === '/api/model' ? send(res, 200, 'application/json', JSON.stringify(m.json)) : send(res, 200, 'application/octet-stream', m.bin);
    } catch (e) { return send(res, 422, 'application/json', JSON.stringify({ error: e.message })); }
  }
  if (u.pathname === '/api/save-snapshot' && req.method === 'POST') {
    // Saves a viewer snapshot to compare/<name>.png (used for look comparisons).
    let body = ''; req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { name, data } = JSON.parse(body), safe = String(name).replace(/[^\w.-]/g, '_');
        fs.mkdirSync(path.join(__dirname, 'compare'), { recursive: true });
        fs.writeFileSync(path.join(__dirname, 'compare', safe + '.png'), Buffer.from(String(data).split(',')[1], 'base64'));
        send(res, 200, 'application/json', '{"ok":true}');
      } catch (e) { send(res, 400, 'application/json', JSON.stringify({ error: e.message })); }
    });
    return;
  }
  if (u.pathname === '/compare-img') {
    const file = path.join(__dirname, 'compare', path.basename(u.searchParams.get('f') || '') + '.png');
    if (fs.existsSync(file)) return send(res, 200, 'image/png', fs.readFileSync(file));
    return send(res, 404, 'text/plain', '');
  }
  if (u.pathname === '/skin-img') {
    // A skin's preview picture (or its small livery badge if there is no preview), for the skin thumbnails.
    const id = path.basename(u.searchParams.get('car') || ''), skin = path.basename(u.searchParams.get('skin') || '');
    if (cars.some(c => c.id === id) && skin) for (const [f, t] of [['preview.jpg', 'image/jpeg'], ['livery.png', 'image/png']]) {
      const file = path.join(CARS, id, 'skins', skin, f);
      if (fs.existsSync(file)) return send(res, 200, t, fs.readFileSync(file));
    }
    return send(res, 404, 'text/plain', '');
  }
  if (u.pathname === '/spin') {
    // Pre-rendered in-game spin frames (spin-render.js): /spin?car=<id>&f=<frame number>
    const id = path.basename(u.searchParams.get('car') || ''), f = String(+u.searchParams.get('f') || 0).padStart(2, '0');
    const file = path.join(__dirname, 'spins', id, f + '.jpg');
    if (id && fs.existsSync(file)) return send(res, 200, 'image/jpeg', fs.readFileSync(file));
    return send(res, 404, 'text/plain', '');
  }
  if (u.pathname === '/api/tex') {
    // A skin's texture file replaces the model's built-in texture of the same name.
    const id = u.searchParams.get('car'), skin = u.searchParams.get('skin') || '', name = path.basename(u.searchParams.get('name') || '');
    try {
      const m = getModel(id);
      let buf = null;
      if (skin && !/[\\/]|\.\./.test(skin)) { const f = path.join(CARS, id, 'skins', skin, name); if (fs.existsSync(f)) buf = fs.readFileSync(f); }
      if (!buf) buf = m.textures.get(name.toLowerCase()) || null;
      if (buf) {
        // Converted textures are kept (up to ~150 MB) so switching skins or looks doesn't decode them again.
        const key = id + '|' + skin + '|' + name.toLowerCase();
        let out = texCache.get(key);
        if (!out) { const conv = ddsToPng(buf); out = conv ? (conv.dds || conv) : buf; texCache.set(key, out); texCacheBytes += out.length; }
        while (texCacheBytes > 48e6 && texCache.size > 1) { const k = texCache.keys().next().value; texCacheBytes -= texCache.get(k).length; texCache.delete(k); }
        return send(res, 200, texType(out, name), out);
      }
    } catch {}
    return send(res, 404, 'text/plain', '');
  }
  if (u.pathname === '/api/send-to-cm' && req.method === 'POST') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      let result;
      try { result = writePreset(JSON.parse(body)); }
      catch (e) { return send(res, 400, 'application/json', JSON.stringify({ error: e.message })); }
      // Open the preset in Content Manager and press "Apply" in its confirmation dialog.
      // ...and pick the skin chosen in the Lap Matcher in Content Manager's skin list (presets can't hold a skin).
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'apply-preset.ps1'), '-PresetFile', result.file];
      const skin = skinInfo(JSON.parse(body));
      if (skin) args.push('-CarName', skin.carName, '-SkinId', skin.id, '-SkinName', skin.name);
      execFile('powershell.exe', args,
        { timeout: 40000, windowsHide: true }, (err, stdout) => {
          const out = String(stdout || '').trim();
          result.applied = /APPLIED/.test(out);
          if (skin) { result.skin = skin.name; result.skinSet = /SKIN:OK/.test(out); }
          if (!result.applied) result.applyError = out.replace(/^ERROR:\s*/, '') || (err && err.message) || 'unknown error';
          send(res, 200, 'application/json', JSON.stringify(result));
        });
    });
    return;
  }
  send(res, 404, 'text/plain', 'Not found');
}).listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Lap Matcher running at ${url}  (close this window to stop it)`);
  if (!process.env.NO_OPEN) exec(`start "" "${url}"`);
  // Requests that arrive meanwhile simply wait: reading is synchronous, so they're answered once it's done.
  scan(); // before any request is handled
  setImmediate(() => { try { trackRoutes.warm(); } catch {} });
});
