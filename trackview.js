// 3D circuit ribbon: the track's AI racing line drawn as a solid road model (real width, exaggerated height),
// spinning on the same showroom floor as the cars. A glowing marker runs the lap at the AI's speed.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const RACE = true; // speed colours only, no floor disc
let renderer, scene, camera, controls, floor, stage, current = null, running = false, token = 0, colorMode = RACE ? 'speed' : 'plain';
const R = 6; // track radius on the turntable (the floor disc is 7)

function init() {
  stage = document.createElement('div');
  stage.className = 'stage3d';
  stage.innerHTML = '<div class="stage-msg"></div><div class="stage-bar">' +
    (RACE ? '' : '<span class="seg"><button data-c="plain" class="on">Road</button><button data-c="speed">Speed</button></span>') +
    '<span class="legend" style="display:none"><i></i>AI speed: slow → fast</span>' +
    '<span class="stage-hint">Drag to turn · scroll to zoom · double-click to resume spinning</span><span class="hscale"></span></div>' +
    '<div class="stage-load"><div class="sl-box"><div class="sl-ring"></div><div class="sl-title">Loading track</div><div class="sl-bar"><i></i></div><div class="sl-step"></div></div></div>';
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.1;
  stage.prepend(renderer.domElement);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101216);
  scene.fog = new THREE.Fog(0x101216, 16, 34);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.05, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, autoRotate: true, autoRotateSpeed: 0.7, enablePan: false, maxPolarAngle: Math.PI / 2 - 0.04 });
  controls.addEventListener('start', () => { controls.autoRotate = false; if (current) current.fitted = false; });
  renderer.domElement.addEventListener('dblclick', () => { controls.autoRotate = true; });

  if (!RACE) {
  floor = new Reflector(new THREE.CircleGeometry(7, 128), { clipBias: 0.003, color: 0x8a8d93, textureWidth: 1024, textureHeight: 1024 });
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const g = document.createElement('canvas'); g.width = g.height = 512;
  const cx = g.getContext('2d'), grd = cx.createRadialGradient(256, 256, 0, 256, 256, 256);
  grd.addColorStop(0, 'rgba(16,18,22,0.5)'); grd.addColorStop(0.6, 'rgba(16,18,22,0.62)'); grd.addColorStop(0.85, 'rgba(16,18,22,0.93)'); grd.addColorStop(1, 'rgba(16,18,22,1)');
  cx.fillStyle = grd; cx.fillRect(0, 0, 512, 512);
  const tint = new THREE.Mesh(new THREE.CircleGeometry(7.01, 128), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(g), transparent: true, depthWrite: false, fog: false }));
  tint.material.map.colorSpace = THREE.SRGBColorSpace; tint.rotation.x = -Math.PI / 2; tint.position.y = 0.001; tint.renderOrder = 1; scene.add(tint);
  }
  const sh = new THREE.Mesh(new THREE.CircleGeometry(7, 64), new THREE.ShadowMaterial({ opacity: 0.5, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.002; sh.receiveShadow = true; sh.renderOrder = 2; scene.add(sh);
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(4, 9, 5); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -7.5, right: 7.5, top: 7.5, bottom: -7.5, near: 1, far: 30 });
  key.shadow.bias = -0.0005; key.shadow.radius = 4; scene.add(key);
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x303030, 1.1));

  if (!RACE) stage.querySelector('.seg').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) setColors(b.dataset.c); });
  new ResizeObserver(resize).observe(stage);
}

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio(); if (floor) floor.getRenderTarget().setSize(Math.round(w * pr), Math.round(h * pr));
  if (current && current.fitted) fit();
}

const msg = t => { const m = stage.querySelector('.stage-msg'); m.textContent = t || ''; m.style.display = t ? '' : 'none'; };
function loader(on, f, text) {
  const el = stage.querySelector('.stage-load');
  el.classList.toggle('done', !on);
  if (f != null) el.querySelector('.sl-bar i').style.width = Math.round(f * 100) + '%';
  if (text != null) el.querySelector('.sl-step').textContent = text;
}

// slow (red) -> amber -> green (fast)
const SPEED = [[0, new THREE.Color(0xe5484d)], [0.5, new THREE.Color(0xf0c04b)], [1, new THREE.Color(0x4cc38a)]];
function speedColor(t, out) {
  t = Math.min(1, Math.max(0, t));
  for (let i = 1; i < SPEED.length; i++) if (t <= SPEED[i][0]) { const [a, ca] = SPEED[i - 1], [b, cb] = SPEED[i]; return out.copy(ca).lerp(cb, (t - a) / (b - a)); }
  return out.copy(SPEED[SPEED.length - 1][1]);
}

function checkerTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 16; const x = c.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4'; x.fillRect(i * 4, j * 4, 4, 4); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t;
}

// Builds the ribbon (top, white edge lines, side walls down to the floor) from the racing line.
function buildTrack(line) {
  const P = line.pts, n = P.length / 3;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  let rad = 1; for (let i = 0; i < n; i++) rad = Math.max(rad, Math.hypot(P[i * 3] - cx, P[i * 3 + 2] - cz));
  const s = R / rad;
  const avgHalf = line.wl ? line.wl.concat(line.wr).reduce((a, b) => a + Math.abs(b), 0) / (2 * n) : 6;
  const wk = Math.max(1, 0.12 / (Math.max(2, avgHalf) * s));        // widen thin ribbons so they read at this scale
  const elev = (maxY - minY) * s, hk = elev > 0 ? Math.min(5, Math.max(1, 0.5 / elev)) : 1; // exaggerate small height changes
  const base = 0.06;
  const pt = i => new THREE.Vector3((P[i * 3] - cx) * s, (P[i * 3 + 1] - minY) * s * hk + base, (P[i * 3 + 2] - cz) * s);
  const pts = Array.from({ length: n }, (_, i) => pt(i));
  const closed = pts[0].distanceTo(pts[n - 1]) < 0.4;
  const up = new THREE.Vector3(0, 1, 0), L = [], Rr = [], dir = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    dir.subVectors(b, a); dir.y = 0; dir.normalize();
    const right = new THREE.Vector3().crossVectors(dir, up).normalize();
    const hl = Math.max(1.5, Math.abs(line.wl ? line.wl[i] : avgHalf)) * s * wk, hr = Math.max(1.5, Math.abs(line.wr ? line.wr[i] : avgHalf)) * s * wk;
    L.push(pts[i].clone().addScaledVector(right, -hl)); Rr.push(pts[i].clone().addScaledVector(right, hr));
  }
  const loopN = closed ? n + 1 : n, at = i => i % n;

  // speeds, normalised for colouring
  let sMin = Infinity, sMax = -Infinity;
  if (line.speed) for (const v of line.speed) { sMin = Math.min(sMin, v); sMax = Math.max(sMax, v); }
  const sNorm = i => line.speed && sMax > sMin ? (line.speed[i] - sMin) / (sMax - sMin) : 0.5;

  const group = new THREE.Group();
  // road surface
  const top = new Float32Array(loopN * 2 * 3), col = new Float32Array(loopN * 2 * 3), idx = [];
  const c = new THREE.Color();
  for (let k = 0; k < loopN; k++) { const i = at(k);
    top.set([L[i].x, L[i].y, L[i].z, Rr[i].x, Rr[i].y, Rr[i].z], k * 6);
    speedColor(sNorm(i), c); col.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 6);
    if (k < loopN - 1) idx.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3); }
  const road = new THREE.BufferGeometry();
  road.setAttribute('position', new THREE.BufferAttribute(top, 3)); road.setAttribute('color', new THREE.BufferAttribute(col, 3));
  road.setIndex(idx); road.computeVertexNormals();
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x9aa1ab, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide });
  const roadMesh = new THREE.Mesh(road, roadMat); roadMesh.castShadow = roadMesh.receiveShadow = true; group.add(roadMesh);

  // white edge lines
  const lineW = Math.min(0.02, (Rr[0].distanceTo(L[0])) * 0.12);
  const edge = (E, other) => {
    const pos = new Float32Array(loopN * 2 * 3), ix = [];
    for (let k = 0; k < loopN; k++) { const i = at(k), inward = other[i].clone().sub(E[i]).normalize();
      const a = E[i].clone(), b = E[i].clone().addScaledVector(inward, lineW); a.y += 0.003; b.y += 0.003;
      pos.set([a.x, a.y, a.z, b.x, b.y, b.z], k * 6);
      if (k < loopN - 1) ix.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe8eaee, roughness: 0.6, side: THREE.DoubleSide }));
  };
  group.add(edge(L, Rr), edge(Rr, L));

  // side walls down to the floor
  const wall = E => {
    const pos = new Float32Array(loopN * 2 * 3), ix = [];
    for (let k = 0; k < loopN; k++) { const i = at(k); pos.set([E[i].x, E[i].y, E[i].z, E[i].x, 0.004, E[i].z], k * 6);
      if (k < loopN - 1) ix.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x343944, roughness: 0.45, metalness: 0.2, side: THREE.DoubleSide }));
    m.castShadow = true; return m;
  };
  group.add(wall(L), wall(Rr));

  // pit lane (thin, lighter)
  if (line.pit && line.pit.length > 6) {
    const Q = line.pit, m = Q.length / 3, pw = Math.max(0.025, lineW * 1.4), pos = new Float32Array(m * 2 * 3), ix = [];
    const q = i => new THREE.Vector3((Q[i * 3] - cx) * s, Math.max(0, (Q[i * 3 + 1] - minY) * s * hk) + base + 0.004, (Q[i * 3 + 2] - cz) * s);
    for (let i = 0; i < m; i++) { const a = q(Math.max(0, i - 1)), b = q(Math.min(m - 1, i + 1)), p = q(i);
      const d = b.sub(a); d.y = 0; d.normalize(); const r = new THREE.Vector3().crossVectors(d, up).multiplyScalar(pw);
      pos.set([p.x - r.x, p.y, p.z - r.z, p.x + r.x, p.y, p.z + r.z], i * 6);
      if (i < m - 1) ix.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
    const pit = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x7d8590, roughness: 0.7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    group.add(pit);
  }

  // start / finish line (checkered), at the first point of the racing line
  {
    const a = L[0], b = Rr[0], len = a.distanceTo(b), d = pts[Math.min(1, n - 1)].clone().sub(pts[0]); d.y = 0; d.normalize();
    const g = new THREE.PlaneGeometry(len, Math.max(0.03, len * 0.25)).rotateX(-Math.PI / 2); // flat, width along x
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: checkerTexture(), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
    m.position.copy(a).lerp(b, 0.5); m.position.y += 0.006;
    m.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x); // across the road
    group.add(m);
  }

  // the runner: a glowing dot that drives the lap at the AI's speed
  const runner = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.05, lineW * 2.4), 20, 12), new THREE.MeshStandardMaterial({ color: 0x3aa0ff, emissive: 0x3aa0ff, emissiveIntensity: 2.2 }));
  const glow = new THREE.PointLight(0x3aa0ff, 0.8, 1.5); runner.add(glow);
  group.add(runner);
  const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  if (closed) cum.push(cum[n - 1] + pts[0].distanceTo(pts[n - 1]));

  return { group, roadMat, road, runner, pts, cum, closed, sNorm, speed: line.speed, hk, wk, height: Math.max(...pts.map(p => p.y)) + 0.05 };
}

function setColors(mode) {
  colorMode = mode;
  stage.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === mode));
  stage.querySelector('.legend').style.display = mode === 'speed' ? '' : 'none';
  if (!current) return;
  const m = current.t.roadMat;
  m.vertexColors = mode === 'speed'; m.color.set(mode === 'speed' ? 0xffffff : 0x9aa1ab); m.needsUpdate = true;
}

// Zoom so the whole turntable model stays in view through the spin.
function fit() {
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h || !current) return;
  const el = 42 * Math.PI / 180, az = current.az ?? Math.atan2(0.9, 1.2);
  const bar = stage.querySelector('.stage-bar'), usable = Math.max(0.5, Math.min(1, (bar.getBoundingClientRect().top - stage.getBoundingClientRect().top - 6) / h));
  const target = new THREE.Vector3(0, current.t.height * 0.3, 0);
  const pts = []; for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; for (const y of [0, current.t.height]) pts.push(new THREE.Vector3(Math.cos(a) * (R + 0.15), y, Math.sin(a) * (R + 0.15))); }
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const fits = d => { camera.position.copy(target).addScaledVector(dir, d); camera.lookAt(target); camera.updateMatrixWorld();
    let top = -1e9, bot = 1e9, x = 0; for (const p of pts) { const v = p.clone().project(camera); x = Math.max(x, Math.abs(v.x)); top = Math.max(top, v.y); bot = Math.min(bot, v.y); }
    return { ok: x <= 0.97 && top - bot <= usable * 2 - 0.06, top, bot }; };
  let lo = 2, hi = 80; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fits(mid).ok) hi = mid; else lo = mid; }
  const r = fits(hi), want = (1 - 0.03 + (1 - usable * 2 + 0.03)) / 2, shift = want - (r.top + r.bot) / 2;
  target.y -= shift * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * hi;
  controls.target.copy(target); camera.position.copy(target).addScaledVector(dir, hi);
  controls.minDistance = hi * 0.35; controls.maxDistance = hi * 2.5; controls.update();
  current.fitted = true;
}

let lastT = performance.now();
function loop() {
  if (!running) return;
  requestAnimationFrame(loop);
  if (!stage.isConnected) return;
  const now = performance.now(), dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  if (current) { // the runner: a lap in about 24 s, faster where the AI is faster
    const t = current.t, total = t.cum[t.cum.length - 1], n = t.pts.length;
    const find = d => { let lo = 0, hi = t.cum.length - 1; while (lo < hi - 1) { const m = (lo + hi) >> 1; if (t.cum[m] <= d) lo = m; else hi = m; } return lo; };
    const v = 0.35 + 0.65 * t.sNorm(find(current.rd || 0) % n);
    current.rd = ((current.rd || 0) + dt * total / 24 * v / 0.68) % total;
    const i = find(current.rd);
    const a = t.pts[i % n], b = t.pts[(i + 1) % n], f = (current.rd - t.cum[i]) / Math.max(1e-6, t.cum[i + 1] - t.cum[i]);
    t.runner.position.copy(a).lerp(b, Math.min(1, Math.max(0, f))); t.runner.position.y += 0.05;
  }
  controls.update();
  renderer.render(scene, camera);
}

export async function show(container, track, layout) {
  if (!renderer) init();
  if (stage.parentNode !== container) container.appendChild(stage);
  resize();
  if (!running) { running = true; loop(); }
  const key = track + '|' + layout;
  if (current && current.key === key) return;
  const my = ++token;
  if (current) { scene.remove(current.t.group); current.t.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); current = null; }
  msg(''); loader(true, 0.2, 'Reading the racing line');
  try {
    const r = await fetch(`/api/track-line?track=${encodeURIComponent(track)}&layout=${encodeURIComponent(layout)}`);
    const line = await r.json();
    if (!r.ok) throw new Error(line.error || 'No racing line');
    if (my !== token) return;
    loader(true, 0.7, 'Building the circuit');
    const t = buildTrack(line);
    scene.add(t.group);
    current = { key, t, fitted: false };
    setColors(colorMode);
    stage.querySelector('.hscale').textContent = t.hk > 1.05 ? `Heights ×${t.hk.toFixed(1)}` : '';
    fit();
    controls.autoRotate = true;
    renderer.compile(scene, camera); renderer.render(scene, camera);
    loader(false, 1, '');
    window.dispatchEvent(new CustomEvent('track3d-ready', { detail: { track, layout, points: t.pts.length, heightScale: t.hk, widthScale: t.wk } }));
  } catch (e) {
    if (my !== token) return;
    loader(false); msg('No 3D view for this layout: ' + e.message);
    window.dispatchEvent(new CustomEvent('track3d-failed', { detail: { track, layout, error: e.message } }));
  }
}
export function hide() { running = false; if (stage && stage.parentNode) stage.parentNode.removeChild(stage); }
export const info = () => current && { points: current.t.pts.length, hk: current.t.hk, wk: current.t.wk };
