// Reader for Assetto Corsa .kn5 model files (textures, materials and the node/mesh tree).
// Encrypted mod models can't be read; parseKn5 throws for them.
const fs = require('fs'), path = require('path');

class Reader {
  constructor(buf) { this.b = buf; this.o = 0; }
  i32() { const v = this.b.readInt32LE(this.o); this.o += 4; return v; }
  u8() { return this.b[this.o++]; }
  f32() { const v = this.b.readFloatLE(this.o); this.o += 4; return v; }
  floats(n) { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = this.f32(); return a; }
  str() {
    const n = this.i32();
    if (n < 0 || n > 4096 || this.o + n > this.b.length) throw new Error('bad string length ' + n + ' at ' + this.o);
    const s = this.b.toString('utf8', this.o, this.o + n); this.o += n; return s;
  }
  bytes(n) {
    if (n < 0 || this.o + n > this.b.length) throw new Error('bad block length ' + n + ' at ' + this.o);
    const s = this.b.subarray(this.o, this.o + n); this.o += n; return s;
  }
}

// Returns { version, textures: [{name, data}], materials: [...], root: node, meshBytes, vertexCount }
// Mesh geometry is packed into Float32/Uint32 arrays to keep memory small.
function parseKn5(buf) {
  try { return parseKn5With(buf, false); }
  catch (e) { try { return parseKn5With(buf, true); } catch (e2) { if (process.env.KN5_DEBUG) console.error("variant:", e2.message); throw e; } }
}

// texExtra: some mod tools write one extra int between the texture count and the first texture.
function parseKn5With(buf, texExtra) {
  const r = new Reader(buf);
  if (buf.toString('latin1', 0, 6) !== 'sc6969') throw new Error('not a kn5 model (encrypted or unknown format)');
  r.o = 6;
  const version = r.i32();
  if (version > 5) r.i32(); // unknown extra header field in newer files

  const textures = [];
  const texCount = r.i32();
  if (texExtra) r.i32();
  for (let n = texCount, i = 0; i < n; i++) {
    r.i32(); // active flag
    const name = r.str();
    const data = r.bytes(r.i32());
    textures.push({ name, data });
  }

  const materials = [];
  for (let n = r.i32(), i = 0; i < n; i++) {
    const m = { name: r.str(), shader: r.str(), props: {}, samplers: {} };
    m.blend = r.u8();
    m.alphaTested = !!r.u8();
    if (version > 4) m.depthMode = r.i32();
    for (let p = r.i32(), j = 0; j < p; j++) {
      const name = r.str(); const v = r.f32(); r.floats(9); // vec2/vec3/vec4 values are unused by AC shaders we care about
      m.props[name] = v;
    }
    for (let s = r.i32(), j = 0; j < s; j++) {
      const name = r.str(); r.i32(); m.samplers[name] = r.str();
    }
    materials.push(m);
  }

  let vertexCount = 0;
  function node() {
    const cls = r.i32(), name = r.str(), childCount = r.i32(), active = !!r.u8();
    const nd = { cls, name, active, children: [] };
    if (cls === 1) {
      nd.matrix = r.floats(16);
    } else if (cls === 2 || cls === 3) {
      r.u8(); nd.visible = !!r.u8(); nd.transparent = !!r.u8();
      if (cls === 3) { for (let b = r.i32(), j = 0; j < b; j++) { r.str(); r.floats(16); } }
      const vc = r.i32(), stride = cls === 2 ? 11 : 19;
      const raw = r.bytes(vc * stride * 4);
      const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), uv = new Float32Array(vc * 2);
      for (let v = 0; v < vc; v++) {
        const o = v * stride * 4;
        for (let k = 0; k < 3; k++) { pos[v * 3 + k] = raw.readFloatLE(o + k * 4); nor[v * 3 + k] = raw.readFloatLE(o + 12 + k * 4); }
        uv[v * 2] = raw.readFloatLE(o + 24); uv[v * 2 + 1] = raw.readFloatLE(o + 28);
      }
      const ic = r.i32(), ib = r.bytes(ic * 2), idx = new Uint32Array(ic);
      for (let k = 0; k < ic; k++) idx[k] = ib.readUInt16LE(k * 2);
      nd.material = r.i32();
      r.i32(); // layer
      if (cls === 2) { nd.lodIn = r.f32(); nd.lodOut = r.f32(); r.floats(4); r.u8(); } // bounding sphere, renderable flag
      else { r.bytes(8); }
      Object.assign(nd, { pos, nor, uv, idx });
      vertexCount += vc;
    } else {
      throw new Error('unknown node class ' + cls + ' at ' + r.o);
    }
    for (let i = 0; i < childCount; i++) nd.children.push(node());
    return nd;
  }
  const root = node();
  // Bytes after the tree are extras some mods append (checksums, encrypted CSP data); the model itself is complete.
  return { version, textures, materials, root, vertexCount, trailing: buf.length - r.o };
}

// Picks the car's main (most detailed) model file.
function mainKn5(carDir) {
  const files = fs.readdirSync(carDir).filter(f => /\.kn5$/i.test(f));
  const lods = path.join(carDir, 'data', 'lods.ini');
  if (fs.existsSync(lods)) {
    const m = fs.readFileSync(lods, 'utf8').match(/\[LOD_0\][^[]*?FILE\s*=\s*([^\r\n;]+)/i);
    if (m && files.some(f => f.toLowerCase() === m[1].trim().toLowerCase())) return path.join(carDir, m[1].trim());
  }
  const id = path.basename(carDir).toLowerCase();
  const exact = files.find(f => f.toLowerCase() === id + '.kn5');
  if (exact) return path.join(carDir, exact);
  const cands = files.filter(f => !/collider|_lod_?[b-z]\b|_lod[b-z]|driver/i.test(f));
  const pick = (cands.length ? cands : files).map(f => [f, fs.statSync(path.join(carDir, f)).size]).sort((a, b) => b[1] - a[1])[0];
  return pick ? path.join(carDir, pick[0]) : null;
}

// Parts that shouldn't show on a showroom turntable: blurred spinning wheels, damage meshes, low-res cockpit stand-ins, etc.
const HIDE = /blur|damage|cockpit_lr|steer_lr|shadow|collider|_dmg|_crash/i; // note: _LR alone means left-rear (wheels), so it is not hidden

// Builds the compact form the browser viewer needs:
// json = { nodes: [{name, matrix?, mesh?: {material, vOff, vCount, iOff, iCount}, children}], materials, textures: [names] }
// bin  = positions | normals | uvs | indices, each section 4-byte aligned.
function toViewer(model) {
  const meshes = [];
  const walk = (nd, hidden) => {
    const hide = hidden || !nd.active || HIDE.test(nd.name);
    const out = { name: nd.name, children: [] };
    if (nd.matrix) out.matrix = nd.matrix;
    if (nd.pos && !hide && nd.visible !== false) { out.mesh = { material: nd.material, node: nd }; meshes.push(out.mesh); }
    for (const c of nd.children) { const w = walk(c, hide); if (w) out.children.push(w); }
    return out.mesh || out.children.length || out.matrix ? out : null;
  };
  const tree = walk(model.root, false);
  let vTotal = 0, iTotal = 0;
  for (const m of meshes) { m.vOff = vTotal; m.vCount = m.node.pos.length / 3; m.iOff = iTotal; m.iCount = m.node.idx.length; vTotal += m.vCount; iTotal += m.iCount; }
  const pos = new Float32Array(vTotal * 3), nor = new Float32Array(vTotal * 3), uv = new Float32Array(vTotal * 2), idx = new Uint32Array(iTotal);
  for (const m of meshes) {
    pos.set(m.node.pos, m.vOff * 3); nor.set(m.node.nor, m.vOff * 3); uv.set(m.node.uv, m.vOff * 2);
    idx.set(m.node.idx, m.iOff);
    delete m.node;
  }
  const bin = Buffer.concat([pos, nor, uv, idx].map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
  const materials = model.materials.map(m => ({
    name: m.name, shader: m.shader, blend: m.blend, alphaTested: m.alphaTested,
    diffuse: m.samplers.txDiffuse || null, normal: m.samplers.txNormal || null, maps: m.samplers.txMaps || null,
    detail: m.samplers.txDetail || null, useDetail: m.props.useDetail || 0, detailUVMultiplier: m.props.detailUVMultiplier || 1,
    ksDiffuse: m.props.ksDiffuse, ksAmbient: m.props.ksAmbient, ksSpecular: m.props.ksSpecular,
    ksSpecularEXP: m.props.ksSpecularEXP, fresnelMaxLevel: m.props.fresnelMaxLevel, isAdditive: m.props.isAdditive,
  }));
  return { json: { tree, materials, textures: model.textures.map(t => t.name), vertexCount: vTotal, indexCount: iTotal }, bin };
}

// Assetto Corsa animation file (.ksanim): per node, a list of frames.
// Version 2 frames are rotation quaternion (x, y, z, w), position (x, y, z), scale (x, y, z); version 1 frames are 4x4 matrices.
// Returns [{ node, ver, frames: [[...numbers]] }] with only the nodes that actually move.
function parseKsanim(buf) {
  let o = 0;
  const i32 = () => { const v = buf.readInt32LE(o); o += 4; return v; };
  const ver = i32(), count = i32(), per = ver === 1 ? 16 : ver === 2 ? 10 : 0;
  if (!per || count < 0 || count > 1000) throw new Error('unknown animation format ' + ver);
  const out = [];
  for (let n = 0; n < count; n++) {
    const len = i32(); const node = buf.toString('latin1', o, o + len); o += len;
    const fc = i32(); if (fc < 0 || o + fc * per * 4 > buf.length) throw new Error('bad animation data');
    const frames = [];
    for (let f = 0; f < fc; f++) { const fr = []; for (let i = 0; i < per; i++) fr.push(+buf.readFloatLE(o + (f * per + i) * 4).toFixed(5)); frames.push(fr); }
    o += fc * per * 4;
    if (fc > 1 && frames[0].some((v, i) => Math.abs(v - frames[fc - 1][i]) > 1e-4)) out.push({ node, ver, frames });
  }
  return out;
}

module.exports = { parseKsanim, parseKn5, mainKn5, toViewer };
