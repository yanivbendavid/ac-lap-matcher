// 3D turntable for the Lap Matcher: shows a car's real Assetto Corsa model, slowly spinning, with its skin.
// Two looks: "basic" (diffuse + detail only, generic room lighting) and "enhanced"
// (AC shine/reflection maps, normal maps, softbox studio reflections, neutral tone curve).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DDSLoader } from 'three/addons/loaders/DDSLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const dds = new DDSLoader();
const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.needsUpdate = true;
let renderer, scene, camera, controls, floor, stage, pmrem, envs = {}, current = null, running = false, loadToken = 0;
const loaderPreview = new URLSearchParams(location.search).get('loader') !== 'off'; // loading placeholder (?loader=off turns it off)
const quality = 'enhanced'; // always the Enhanced look (the Basic look is no longer offered)

// A dark studio with large softboxes: gives the long, clean highlights of a showroom.
function studioScene() {
  const s = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(30, 14, 30), new THREE.MeshBasicMaterial({ color: 0x0b0c0e, side: THREE.BackSide }));
  room.position.y = 6; s.add(room);
  const panel = (w, h, power, x, y, z, rx, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0); s.add(m);
  };
  panel(10, 3, 5, 0, 9, 0, Math.PI / 2, 0);          // overhead softbox
  panel(1.2, 8, 3.5, -9, 5, -2, 0, Math.PI / 2);     // left strip
  panel(1.2, 8, 3.5, 9, 5, 2, 0, -Math.PI / 2);      // right strip
  panel(12, 1.0, 2.5, 0, 4, -12, 0, 0);              // back strip
  panel(6, 2.5, 1.2, 0, 3, 12, 0, Math.PI);          // soft front fill
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ color: 0x1a1b1e }));
  ground.rotation.x = -Math.PI / 2; s.add(ground);
  return s;
}

function applyLook() {
  if (!envs[quality]) envs[quality] = pmrem.fromScene(quality === 'enhanced' ? studioScene() : new RoomEnvironment(), 0.04).texture;
  scene.environment = envs[quality];
  renderer.toneMapping = quality === 'enhanced' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = quality === 'enhanced' ? 1.1 : 1.0;
  stage.querySelector('.doors-btn').addEventListener('click', () => toggleDoors());
  stage.querySelectorAll('[data-q]').forEach(b => b.classList.toggle('on', b.dataset.q === quality));
}

function init() {
  stage = document.createElement('div');
  stage.className = 'stage3d';
  stage.innerHTML = '<div class="stage-msg"></div><div class="stage-skins"></div><div class="stage-bar">' +
    '<span class="seg stage-doors" style="display:none"><button class="doors-btn">Open doors</button></span>' +
    '<span class="stage-hint">Drag to turn · scroll to zoom · double-click to resume spinning</span></div>' +
    (loaderPreview ? '<div class="stage-load"><img class="sl-bg" alt=""><div class="sl-box"><div class="sl-ring"></div>' +
      '<div class="sl-title">Loading 3D model</div><div class="sl-bar"><i></i></div><div class="sl-step"></div></div></div>' : '');
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25) /* lower memory; little visible difference at this size */);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.prepend(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101216);
  scene.fog = new THREE.Fog(0x101216, 14, 30);
  pmrem = new THREE.PMREMGenerator(renderer);

  camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.05, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.2;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.enablePan = false;
  controls.addEventListener('start', () => { controls.autoRotate = false; if (current) current.fitted = false; }); // the user's own zoom stays
  renderer.domElement.addEventListener('dblclick', () => { controls.autoRotate = true; });

  // Turntable: a polished showroom floor. A mirror disc reflects the car, a dark tint over it softens the
  // reflection and fades it into the background towards the edge, and a shadow layer sits on top.
  floor = new Reflector(new THREE.CircleGeometry(7, 128), { clipBias: 0.003, color: 0x8a8d93, textureWidth: 1024, textureHeight: 1024 });
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const g = document.createElement('canvas'); g.width = g.height = 512;
  const cx = g.getContext('2d'), grd = cx.createRadialGradient(256, 256, 0, 256, 256, 256);
  grd.addColorStop(0, 'rgba(16,18,22,0.42)'); grd.addColorStop(0.45, 'rgba(16,18,22,0.55)'); grd.addColorStop(0.8, 'rgba(16,18,22,0.92)'); grd.addColorStop(1, 'rgba(16,18,22,1)');
  cx.fillStyle = grd; cx.fillRect(0, 0, 512, 512);
  const tint = new THREE.Mesh(new THREE.CircleGeometry(7.01, 128), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(g), transparent: true, depthWrite: false, fog: false }));
  tint.material.map.colorSpace = THREE.SRGBColorSpace;
  tint.rotation.x = -Math.PI / 2; tint.position.y = 0.001; tint.renderOrder = 1; scene.add(tint);
  const shadowFloor = new THREE.Mesh(new THREE.CircleGeometry(7, 64), new THREE.ShadowMaterial({ opacity: 0.45, depthWrite: false }));
  shadowFloor.rotation.x = -Math.PI / 2; shadowFloor.position.y = 0.002; shadowFloor.receiveShadow = true; shadowFloor.renderOrder = 2; scene.add(shadowFloor);

  const key = new THREE.DirectionalLight(0xffffff, 2.8);
  key.position.set(4, 8, 5); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 25 });
  key.shadow.bias = -0.0004; key.shadow.radius = 6;
  scene.add(key);
  scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x202020, 0.5));

  new ResizeObserver(resize).observe(stage);
  // Mouse wheel scrolls the thumbnail row sideways.
  stage.querySelector('.stage-skins').addEventListener('wheel', e => {
    const box = e.currentTarget; if (box.scrollWidth <= box.clientWidth || !e.deltaY) return;
    e.preventDefault(); box.scrollLeft += e.deltaY;
  }, { passive: false });
  stage.querySelector('.stage-skins').addEventListener('click', e => {
    const b = e.target.closest('[data-skin]');
    if (!b || !current || b.dataset.skin === current.skin) return;
    markSkin(b.dataset.skin); applySkin(b.dataset.skin);
  });
  applyLook();
}

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio() * 0.5; // the reflection is half size: it is softened anyway floor.getRenderTarget().setSize(Math.round(w * pr), Math.round(h * pr));
  if (current && current.fitted) fitCamera();
}

// The car's outline seen from above: the convex hull of (a sample of) its vertices on the floor plane.
function outlineOf(root) {
  root.updateMatrixWorld(true);
  const meshes = []; let total = 0;
  root.traverse(o => { if (o.isMesh && o.visible) { meshes.push(o); total += o.geometry.attributes.position.count; } });
  const stride = Math.max(1, Math.floor(total / 30000)), v = new THREE.Vector3(), pts = [];
  for (const m of meshes) { const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += stride) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); pts.push([v.x, v.z]); } }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  return hull.length >= 3 ? hull : [[-1, -2], [1, -2], [1, 2], [-1, 2]];
}

// Zooms in as far as possible while the whole car stays in view at every angle of the turntable spin,
// above the buttons and skin thumbnails along the bottom. Keeps the current viewing direction.
function fitCamera() {
  const c = current; if (!c) return;
  const { radius, height } = c.dims, w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
  const bar = stage.querySelector('.stage-bar'), stageTop = stage.getBoundingClientRect().top;
  const usableBottom = Math.max(h * 0.5, Math.min(h, bar.getBoundingClientRect().top - stageTop - 6)) / h; // fraction of height
  const pad = 0.04; // small margin around the car
  const yMin = 1 - 2 * usableBottom + pad, yMax = 1 - pad, xMax = 1 - pad;
  // The car's outline seen from above, at floor and roof height, turned through the whole spin (every 5 degrees).
  const pts = [];
  for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (const [x, z] of c.dims.outline) for (const y of [0, height]) pts.push(new THREE.Vector3(x * ca - z * sa, y, x * sa + z * ca)); }
  const target = new THREE.Vector3(0, height * 0.5, 0);
  const dir = camera.position.clone().sub(controls.target).normalize();
  const place = d => { camera.position.copy(target).addScaledVector(dir, d); camera.lookAt(target); camera.updateMatrixWorld(); };
  const span = () => { let top = -Infinity, bottom = Infinity, x = 0, behind = false;
    for (const p of pts) { const v = p.clone().project(camera); if (v.z > 1) behind = true; x = Math.max(x, Math.abs(v.x)); top = Math.max(top, v.y); bottom = Math.min(bottom, v.y); }
    return { top, bottom, x, behind }; };
  const fits = d => { place(d); const r = span(); return !r.behind && r.x <= xMax && r.top - r.bottom <= yMax - yMin; };
  let hi = radius * 20;
  for (let pass = 0; pass < 3; pass++) {
    let lo = radius * 0.3; hi = radius * 20;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    // Raise or lower the aim (straight up/down, so the car still spins in place) to centre it above the bottom bar.
    place(hi); const r = span();
    const shiftNdc = ((yMax + yMin) - (r.top + r.bottom)) / 2;
    const worldPerNdc = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * hi;
    const upY = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).y || 1;
    target.y -= shiftNdc * worldPerNdc / upY;
  }
  while (!fits(hi) && hi < radius * 40) hi *= 1.02; // make sure the final aim still fits
  controls.target.copy(target);
  camera.position.copy(target).addScaledVector(dir, hi);
  controls.minDistance = Math.min(controls.minDistance, hi * 0.5);
  controls.maxDistance = Math.max(controls.maxDistance, hi * 2.5);
  controls.update();
  c.fitted = true;
}

function loop() {
  if (!running) return;
  requestAnimationFrame(loop);
  if (!stage.isConnected) return;
  stepDoors();
  controls.update();
  renderer.render(scene, camera);
}

// Doors: plays the car's own door animations (animations/car_door_*.ksanim) forwards or backwards.
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _q2 = new THREE.Quaternion(), _p2 = new THREE.Vector3(), _s2 = new THREE.Vector3(), _m = new THREE.Matrix4();
function frameParts(tr, k, p, q, sc) {
  const f = tr.frames[k];
  if (tr.ver === 1) { _m.fromArray(f).decompose(p, q, sc); return; }
  q.set(f[0], f[1], f[2], f[3]).normalize(); p.set(f[4], f[5], f[6]); sc.set(f[7], f[8], f[9]);
}
function poseDoors(t) {
  for (const tr of current.doors) {
    const x = t * (tr.frames.length - 1), k = Math.floor(x), a = x - k, k2 = Math.min(k + 1, tr.frames.length - 1);
    frameParts(tr, k, _p, _q, _s); frameParts(tr, k2, _p2, _q2, _s2);
    _p.lerp(_p2, a); _q.slerp(_q2, a); _s.lerp(_s2, a);
    tr.obj.matrix.compose(_p, _q, _s); tr.obj.matrixWorldNeedsUpdate = true;
  }
}
function stepDoors() {
  const c = current; if (!c || !c.doors.length || c.doorT === c.doorTarget) return;
  const step = 1 / 70; // about 1.2 seconds from closed to open
  c.doorT = c.doorTarget > c.doorT ? Math.min(c.doorTarget, c.doorT + step) : Math.max(c.doorTarget, c.doorT - step);
  const e = c.doorT * c.doorT * (3 - 2 * c.doorT); // ease in and out
  poseDoors(e);
}
export function toggleDoors(open) {
  const c = current; if (!c || !c.doors.length) return;
  c.doorTarget = open === undefined ? (c.doorTarget ? 0 : 1) : (open ? 1 : 0);
  stage.querySelector('.doors-btn').textContent = c.doorTarget ? 'Close doors' : 'Open doors';
}
function setupDoors(info, root) {
  const byName = new Map(), byLower = new Map();
  root.traverse(o => { if (o.name) { if (!byName.has(o.name)) byName.set(o.name, o); if (!byLower.has(o.name.toLowerCase())) byLower.set(o.name.toLowerCase(), o); } });
  const seen = new Set(), tracks = [];
  for (const a of info.doors || []) {
    const obj = byName.get(a.node) || byLower.get(a.node.toLowerCase());
    if (!obj || seen.has(obj) || !obj.matrix) continue;
    seen.add(obj); obj.matrixAutoUpdate = false; tracks.push({ obj, frames: a.frames, ver: a.ver });
  }
  stage.querySelector('.stage-doors').style.display = tracks.length ? '' : 'none';
  stage.querySelector('.doors-btn').textContent = 'Open doors';
  return tracks;
}

// Skin thumbnails along the bottom of the stage.
function showSkins(car, skins, skin) {
  const box = stage.querySelector('.stage-skins'), esc = s => s.replace(/[&<>"]/g, ch => '&#' + ch.charCodeAt(0) + ';');
  box.innerHTML = skins.length > 1 ? skins.map(s => `<button data-skin="${esc(s)}" title="${esc(s.replace(/_/g, ' '))}">` +
    `<img loading="lazy" src="/skin-img?car=${encodeURIComponent(car)}&skin=${encodeURIComponent(s)}" alt=""></button>`).join('') : '';
  stage.classList.toggle('has-skins', skins.length > 1);
  markSkin(skin);
}
function markSkin(skin) {
  const box = stage.querySelector('.stage-skins');
  box.querySelectorAll('[data-skin]').forEach(b => b.classList.toggle('on', b.dataset.skin === skin));
  const on = box.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// Loading placeholder: covers the stage (photo backdrop, spinner, progress) until the car is fully built and textured.
function loader(on, car) {
  const el = stage.querySelector('.stage-load'); if (!el) return;
  if (on) {
    const bg = el.querySelector('.sl-bg');
    bg.style.opacity = 0; bg.onload = () => { bg.style.opacity = ''; }; bg.onerror = () => { bg.style.opacity = 0; };
    bg.src = '/img?car=' + encodeURIComponent(car);
    progress(0.04, 'Reading the model');
    el.classList.remove('done');
  } else el.classList.add('done');
}
function progress(f, text) {
  const el = stage.querySelector('.stage-load'); if (!el) return;
  el.querySelector('.sl-bar i').style.width = Math.round(Math.min(1, f) * 100) + '%';
  if (text != null) el.querySelector('.sl-step').textContent = text;
}
function msg(text) { const m = stage.querySelector('.stage-msg'); m.textContent = text || ''; m.style.display = text ? '' : 'none'; }

// --- textures (colour textures are sRGB; normal and shine maps are linear data) ---
async function loadTexture(car, skin, name, cache, linear = false) {
  const key = skin + '|' + name.toLowerCase() + (linear ? '|lin' : '');
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const r = await fetch(`/api/tex?car=${encodeURIComponent(car)}&skin=${encodeURIComponent(skin || '')}&name=${encodeURIComponent(name)}`);
    if (!r.ok) return null;
    const type = r.headers.get('content-type') || '', buf = await r.arrayBuffer();
    let tex;
    if (type.includes('dds')) {
      const d = dds.parse(buf, true);
      if (!d || !d.mipmaps || !d.mipmaps.length || d.format === undefined) return null; // format the browser can't decode
      tex = new THREE.CompressedTexture(d.mipmaps, d.width, d.height, d.format);
      tex.minFilter = d.mipmapCount === 1 ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
    } else {
      const bmp = await createImageBitmap(new Blob([buf]), { imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      tex = new THREE.Texture(bmp);
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
    }
    tex.flipY = false;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  })().catch(() => null);
  cache.set(key, p);
  return p;
}

// --- materials: approximate AC's shaders with physically based ones ---
function makeMaterial(m) {
  const enh = quality === 'enhanced';
  const exp = m.ksSpecularEXP || 20;
  const rough = Math.min(0.9, Math.max(0.12, 1.25 - Math.log2(exp) / 6));
  const name = (m.name + ' ' + m.shader).toLowerCase();
  const paint = /multimap/i.test(m.shader) && !/tyre|tire|rubber|rim|wheel|interior|seat/i.test(m.name);
  // AC's own blend flag decides transparency (1 = see-through). Opaque "black glass" parts stay opaque; names are only a fallback.
  const glass = m.blend === 1 || (m.blend == null && /glass|window|windscreen|lights?_glass/.test(name));
  if (m.blend === 2) m.alphaTested = true; // alpha-to-coverage: treated as a cut-out
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: /tyre|tire|rubber/.test(name) ? 0.92 : paint ? (enh ? 0.4 : 0.32) : rough,
    metalness: /chrome|metal|rim/.test(name) ? 0.6 : 0.0,
    clearcoat: paint ? (enh ? 1.0 : 0.7) : 0.0,
    clearcoatRoughness: enh ? 0.03 : 0.04,
    envMapIntensity: enh ? (paint ? 1.0 : 0.9) : (paint ? 0.55 : 0.7),
    side: THREE.FrontSide,
  });
  if (glass) { mat.transparent = true; mat.depthWrite = false; mat.opacity = m.diffuse ? 1 : 0.35; mat.roughness = enh ? 0.0 : 0.05; if (enh) mat.envMapIntensity = 1.3; }
  if (m.alphaTested || /ksPerPixelAT/i.test(m.shader)) { mat.alphaTest = 0.5; mat.transparent = false; }
  // Note: AC's isAdditive only changes how reflections mix in. It is not a transparency setting, so it is ignored here.

  // Shader additions, all keyed on the diffuse UVs:
  //  - AC "detail" blend: where the diffuse is transparent, the tiled detail texture shows (many Kunos paints keep their colour there).
  //  - enhanced: AC "maps" texture: R = specular strength, G = gloss, B = reflection strength.
  const useDetail = !!(m.useDetail && m.detail), useMaps = enh && !!m.maps && /multimap/i.test(m.shader);
  if (!useDetail && !useMaps) return mat;
  const u = mat.userData;
  u.detail = { value: WHITE }; u.detailMult = { value: m.detailUVMultiplier || 1 }; u.acMaps = { value: WHITE };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { detailMap: u.detail, detailMult: u.detailMult, acMaps: u.acMaps });
    let f = 'uniform sampler2D detailMap;\nuniform float detailMult;\nuniform sampler2D acMaps;\n' + sh.fragmentShader;
    if (useDetail) f = f.replace('#include <map_fragment>', `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  vec3 detailColor = texture2D( detailMap, vMapUv * detailMult ).rgb;
  sampledDiffuseColor.rgb = mix( detailColor, sampledDiffuseColor.rgb, sampledDiffuseColor.a );
  sampledDiffuseColor.a = 1.0;
  diffuseColor *= sampledDiffuseColor;
#endif`);
    if (useMaps) {
      f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  vec4 acM = vec4( 1.0 );
#ifdef USE_MAP
  acM = texture2D( acMaps, vMapUv );
#endif
  roughnessFactor = clamp( roughnessFactor * mix( 1.8, 0.45, acM.g ), 0.03, 1.0 );`);
      f = f.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  material.specularColor *= mix( 0.15, 1.0, acM.r );
  material.specularF90 *= mix( 0.15, 1.0, acM.r );
#ifdef USE_CLEARCOAT
  material.clearcoat *= acM.b;
#endif`);
    }
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'ac' + (useDetail ? 'D' : '') + (useMaps ? 'M' : '');
  return mat;
}

async function applySkin(skin, onProgress) {
  const c = current; c.skin = skin;
  const cnt = { n: 0, done: 0 };
  const seen = new Set(); // shared textures count once
  const load = (...a) => {
    const p = loadTexture(...a);
    if (!seen.has(p)) { seen.add(p); cnt.n++; p.finally(() => { cnt.done++; if (onProgress) onProgress(cnt.done, cnt.n); }); }
    return p;
  };
  const enh = c.quality === 'enhanced';
  await Promise.all(c.materials.map(async (mat, i) => {
    const info = c.info.materials[i];
    if (!info || !info.diffuse) return;
    const [tex, det, maps, nrm] = await Promise.all([
      load(c.car, skin, info.diffuse, c.texCache),
      mat.userData.detail && info.detail ? load(c.car, skin, info.detail, c.texCache) : null,
      enh && mat.userData.acMaps && info.maps ? load(c.car, skin, info.maps, c.texCache, true) : null,
      // Damage and flat normal maps add nothing on a clean car, so they're skipped.
      enh && info.normal && !/flat|damage|dmg/i.test(info.normal) ? load(c.car, skin, info.normal, c.texCache, true) : null,
    ]);
    if (c !== current) return;
    mat.map = tex;
    if (det) mat.userData.detail.value = det;
    if (maps) mat.userData.acMaps.value = maps;
    if (nrm) { mat.normalMap = nrm; mat.normalScale.set(1, -1); } // DirectX-style normal maps: green channel flipped
    mat.needsUpdate = true;
  }));
}

function dispose() {
  if (!current) return;
  scene.remove(current.root);
  current.root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  current.materials.forEach(m => m.dispose());
  for (const p of current.texCache.values()) p.then(t => { if (!t) return; t.dispose(); if (t.image && t.image.close) t.image.close(); }); // also free the decoded picture
  current = null;
  renderer.renderLists.dispose();
}

export function setQuality() {} // kept for older callers: the look is always Enhanced
export const getQuality = () => quality;

export async function show(container, car, skin, keepView) {
  if (!renderer) init();
  if (stage.parentNode !== container) container.appendChild(stage);
  resize();
  if (!running) { running = true; loop(); }
  if (current && current.car === car) return;
  const token = ++loadToken, tStart = performance.now();
  dispose();
  if (loaderPreview) loader(true, car); else msg('Loading 3D model…');
  try {
    const r = await fetch('/api/model?car=' + encodeURIComponent(car));
    const info = await r.json();
    if (!r.ok) throw new Error(info.error || 'could not read the model');
    if (token === loadToken) progress(0.15, 'Downloading the body');
    const bin = await (await fetch('/api/model-bin?car=' + encodeURIComponent(car))).arrayBuffer();
    if (token !== loadToken) return;
    progress(0.3, 'Building the car');
    const V = info.vertexCount, I = info.indexCount;
    const pos = new Float32Array(bin, 0, V * 3), nor = new Float32Array(bin, V * 12, V * 3),
          uv = new Float32Array(bin, V * 24, V * 2), idx = new Uint32Array(bin, V * 32, I);
    const materials = info.materials.map(makeMaterial);
    const fallback = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const build = n => {
      let obj;
      if (n.mesh) {
        const m = n.mesh, geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(m.vOff * 3, (m.vOff + m.vCount) * 3), 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(m.vOff * 3, (m.vOff + m.vCount) * 3), 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(m.vOff * 2, (m.vOff + m.vCount) * 2), 2));
        geo.setIndex(new THREE.BufferAttribute(idx.subarray(m.iOff, m.iOff + m.iCount), 1));
        obj = new THREE.Mesh(geo, materials[m.material] || fallback);
        obj.castShadow = !(materials[m.material] && materials[m.material].transparent);
      } else obj = new THREE.Group();
      obj.name = n.name;
      if (n.matrix) { obj.matrixAutoUpdate = false; obj.matrix.fromArray(n.matrix); }
      for (const ch of n.children) obj.add(build(ch));
      return obj;
    };
    const model = build(info.tree);
    // Used as-is: mirroring it would reverse number plates and text.
    const root = new THREE.Group();
    root.add(model);
    root.updateMatrixWorld(true);
    // Center the car on the turntable and rest it on the floor.
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    root.position.set(-mid.x, -box.min.y, -mid.z);
    scene.add(root);
    const len = Math.max(size.x, size.z);
    if (keepView) { camera.position.copy(keepView.pos); controls.target.copy(keepView.target); controls.autoRotate = keepView.auto; }
    else {
      // Front three-quarter view, looking down at the car at a fixed 10 degrees (the zoom-to-fit then sets the distance).
      const el = 10 * Math.PI / 180, az = Math.atan2(0.95, 1.15), dist = len * 1.5;
      camera.position.set(Math.sin(az) * Math.cos(el) * dist, size.y * 0.42 + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist);
      controls.target.set(0, size.y * 0.42, 0);
      controls.autoRotate = true;
    }
    controls.minDistance = len * 0.5; controls.maxDistance = len * 4;
    controls.update();

    current = { car, root, info, materials, texCache: new Map(), skin, quality, doors: setupDoors(info, root), doorT: 0, doorTarget: 0,
      dims: { radius: Math.hypot(size.x, size.z) / 2, height: size.y, outline: outlineOf(root) }, fitted: false };
    showSkins(car, info.skins, skin || info.skins[0] || '');
    if (!keepView) fitCamera();
    msg('');
    progress(0.35, 'Painting');
    await applySkin(skin || info.skins[0] || '', (d, n) => { if (token === loadToken) progress(0.35 + 0.55 * d / n, `Textures ${d} of ${n}`); });
    if (token === loadToken) progress(0.95, 'Finishing');
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
    if (token === loadToken) { progress(1); loader(false); }
    if (token === loadToken) window.dispatchEvent(new CustomEvent('car3d-ready', { detail: { car, quality, ms: Math.round(performance.now() - tStart) } }));
  } catch (e) {
    if (token === loadToken) {
      loader(false);
      msg('No 3D view for this car: ' + e.message); showSkins(car, [], ''); stage.querySelector('.stage-doors').style.display = 'none';
      window.dispatchEvent(new CustomEvent('car3d-failed', { detail: { car, error: e.message } }));
    }
  }
}

export function hide() {
  running = false;
  if (stage && stage.parentNode) stage.parentNode.removeChild(stage);
}

// Fixed viewpoint (degrees around the car), e.g. for side-by-side comparisons. Stops the spinning.
export function setView(deg) {
  if (!current) return;
  const d = camera.position.distanceTo(controls.target), y = camera.position.y - controls.target.y, h = Math.sqrt(Math.max(d * d - y * y, 0.01));
  const a = deg * Math.PI / 180;
  camera.position.set(controls.target.x + Math.sin(a) * h, camera.position.y, controls.target.z + Math.cos(a) * h);
  controls.autoRotate = false; controls.update();
}

// Current view as a PNG data URL (for comparisons).
export function snapshot() { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/png'); }

// Sets how far the camera looks down at the car (degrees), keeping its distance and direction around the car.
export function setElevation(deg) {
  if (!current) return;
  const off = camera.position.clone().sub(controls.target), d = off.length(), az = Math.atan2(off.x, off.z), e = deg * Math.PI / 180;
  camera.position.set(controls.target.x + Math.sin(az) * Math.cos(e) * d, controls.target.y + Math.sin(e) * d, controls.target.z + Math.cos(az) * Math.cos(e) * d);
  controls.update();
}
export function getElevation() {
  const off = camera.position.clone().sub(controls.target);
  return Math.asin(off.y / off.length()) * 180 / Math.PI;
}
