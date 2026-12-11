// BC7 (BPTC) texture decoder: turns BC7 block data into plain RGBA pixels.
// Browsers can't read BC7 DDS files, so the server decodes them and sends PNGs.

// Which subset each of the 16 pixels belongs to, for the 64 two-subset partitions (bit i = pixel i is in subset 1).
const P2 = [0xCCCC, 0x8888, 0xEEEE, 0xECC8, 0xC880, 0xFEEC, 0xFEC8, 0xEC80, 0xC800, 0xFFEC, 0xFE80, 0xE800, 0xFFE8, 0xFF00, 0xFFF0, 0xF000,
  0xF710, 0x008E, 0x7100, 0x08CE, 0x008C, 0x7310, 0x3100, 0x8CCE, 0x088C, 0x3110, 0x6666, 0x366C, 0x17E8, 0x0FF0, 0x718E, 0x399C,
  0xAAAA, 0xF0F0, 0x5A5A, 0x33CC, 0x3C3C, 0x55AA, 0x9696, 0xA55A, 0x73CE, 0x13C8, 0x324C, 0x3BDC, 0x6996, 0xC33C, 0x9966, 0x0660,
  0x0272, 0x04E4, 0x4E40, 0x2720, 0xC936, 0x936C, 0x39C6, 0x639C, 0x9336, 0x9CC6, 0x817E, 0xE718, 0xCCF0, 0x0FCC, 0x7744, 0xEE22]
  .map(m => Array.from({ length: 16 }, (_, i) => (m >> i) & 1));

// The 64 three-subset partitions, one string of 16 subset numbers each.
const P3 = ['0011001102212222', '0001001122112221', '0000200122112211', '0222002200110111', '0000000011221122', '0011001100220022',
  '0022002211111111', '0011001122112211', '0000000011112222', '0000111111112222', '0000111122222222', '0012001200120012',
  '0112011201120112', '0122012201220122', '0011011211221222', '0011200122002220', '0001001101121122', '0111001120012200',
  '0000112211221122', '0022002200221111', '0111011102220222', '0001000122212221', '0000001101220122', '0000110022102210',
  '0122012200110000', '0012001211222222', '0110122112210110', '0000011012211221', '0022110211020022', '0110011020022222',
  '0011012201220011', '0000200022112221', '0000000211221222', '0222002200120011', '0011001200220222', '0120012001200120',
  '0000111122220000', '0120120120120120', '0120201212010120', '0011220011220011', '0011112222000011', '0101010122222222',
  '0000000021212121', '0022112200221122', '0022001100220011', '0220122102201221', '0101222222220101', '0000212121212121',
  '0101010101012222', '0222011102220111', '0002111200021112', '0000211221122112', '0222011101110222', '0002111211120002',
  '0110011001102222', '0000000021122112', '0110011022222222', '0022001100110022', '0022112211220022', '0000000000002112',
  '0002000100020001', '0222122202221222', '0101222222222222', '0111201122012220'].map(s => [...s].map(Number));

// Anchor pixels: the second subset's anchor for two-subset partitions, and the second and third subsets' anchors for three.
const A2 = [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2,
  15, 15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15];
const A3a = [3, 3, 15, 15, 8, 3, 15, 15, 8, 8, 6, 6, 6, 5, 3, 3, 3, 3, 8, 15, 3, 3, 6, 10, 5, 8, 8, 6, 8, 5, 15, 15,
  8, 15, 3, 5, 6, 10, 8, 15, 15, 3, 15, 5, 15, 15, 15, 15, 3, 15, 5, 5, 5, 8, 5, 10, 5, 10, 8, 13, 15, 12, 3, 3];
const A3b = [15, 8, 8, 3, 15, 15, 3, 8, 15, 15, 15, 15, 15, 15, 15, 8, 15, 8, 15, 3, 15, 8, 15, 8, 3, 15, 6, 10, 15, 15, 10, 8,
  15, 3, 15, 10, 10, 8, 9, 10, 6, 15, 8, 15, 3, 6, 6, 8, 15, 3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 15, 15, 8];

const W = { 2: [0, 21, 43, 64], 3: [0, 9, 18, 27, 37, 46, 55, 64], 4: [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64] };

// Per mode: subsets, partition bits, rotation bits, index-selection bits, colour bits, alpha bits,
// per-endpoint p-bits, shared p-bits, index bits, second index bits.
const MODES = [[3, 4, 0, 0, 4, 0, 1, 0, 3, 0], [2, 6, 0, 0, 6, 0, 0, 1, 3, 0], [3, 6, 0, 0, 5, 0, 0, 0, 2, 0], [2, 6, 0, 0, 7, 0, 1, 0, 2, 0],
  [1, 0, 2, 1, 5, 6, 0, 0, 2, 3], [1, 0, 2, 0, 7, 8, 0, 0, 2, 2], [1, 0, 0, 0, 7, 7, 1, 0, 4, 0], [2, 6, 0, 0, 5, 5, 1, 0, 2, 0]];

// Checks the tables against each other: every anchor pixel must sit in the subset it anchors.
function selfCheck() {
  for (let p = 0; p < 64; p++) {
    if (P2[p][0] !== 0 || P2[p][A2[p]] !== 1) return `two-subset partition ${p}`;
    if (P3[p][0] !== 0 || P3[p][A3a[p]] !== 1 || P3[p][A3b[p]] !== 2) return `three-subset partition ${p}`;
  }
  return null;
}

// Decodes one 16-byte block at `src[off]` into `px` (16 pixels x RGBA).
function decodeBlock(src, off, px) {
  let pos = 0;
  const bits = n => { let v = 0; for (let i = 0; i < n; i++, pos++) v |= ((src[off + (pos >> 3)] >> (pos & 7)) & 1) << i; return v; };
  let mode = 0; while (mode < 8 && !bits(1)) mode++;
  if (mode === 8) { px.fill(0); return; } // reserved mode: transparent black, as the spec says
  const [ns, pb, rb, isb, cb, ab, epb, spb, ib, ib2] = MODES[mode];
  const part = bits(pb), rot = bits(rb), sel = bits(isb);
  const n = ns * 2, ep = Array.from({ length: n }, () => [0, 0, 0, 255]);
  for (let c = 0; c < 3; c++) for (let e = 0; e < n; e++) ep[e][c] = bits(cb);
  if (ab) for (let e = 0; e < n; e++) ep[e][3] = bits(ab);
  const pbits = epb ? Array.from({ length: n }, () => bits(1)) : spb ? Array.from({ length: ns }, () => bits(1)).flatMap(p => [p, p]) : null;
  const expand = (v, nb) => { v <<= 8 - nb; return v | (v >> nb); };
  for (let e = 0; e < n; e++) {
    for (let c = 0; c < 4; c++) {
      const nb = c < 3 ? cb : ab;
      if (c === 3 && !ab) continue;
      ep[e][c] = pbits ? expand((ep[e][c] << 1) | pbits[e], nb + 1) : expand(ep[e][c], nb);
    }
  }
  const subset = ns === 1 ? null : ns === 2 ? P2[part] : P3[part];
  const anchor = i => i === 0 || (ns === 2 && i === A2[part]) || (ns === 3 && (i === A3a[part] || i === A3b[part]));
  const idx = new Array(16), idx2 = new Array(16);
  for (let i = 0; i < 16; i++) idx[i] = bits(anchor(i) ? ib - 1 : ib);
  if (ib2) for (let i = 0; i < 16; i++) idx2[i] = bits(i === 0 ? ib2 - 1 : ib2);
  const mix = (a, b, w) => ((64 - w) * a + w * b + 32) >> 6;
  for (let i = 0; i < 16; i++) {
    const s = subset ? subset[i] : 0, e0 = ep[s * 2], e1 = ep[s * 2 + 1];
    let ci = idx[i], cbits = ib, ai = idx[i], abits = ib;
    if (ib2) { if (sel) { ci = idx2[i]; cbits = ib2; } else { ai = idx2[i]; abits = ib2; } }
    const o = i * 4, cw = W[cbits][ci], aw = W[abits][ai];
    px[o] = mix(e0[0], e1[0], cw); px[o + 1] = mix(e0[1], e1[1], cw); px[o + 2] = mix(e0[2], e1[2], cw);
    px[o + 3] = ab ? mix(e0[3], e1[3], aw) : 255;
    if (rot) { const t = px[o + 3]; px[o + 3] = px[o + rot - 1]; px[o + rot - 1] = t; }
  }
}

// Decodes a whole BC7 image (`data` starts at its first block) into a w*h*4 RGBA buffer.
function decodeBC7(data, w, h) {
  const out = Buffer.alloc(w * h * 4), px = new Uint8Array(64), bw = Math.ceil(w / 4), bh = Math.ceil(h / 4);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const off = (by * bw + bx) * 16;
    if (off + 16 > data.length) return out;
    decodeBlock(data, off, px);
    for (let y = 0; y < 4; y++) {
      const yy = by * 4 + y; if (yy >= h) break;
      for (let x = 0; x < 4; x++) {
        const xx = bx * 4 + x; if (xx >= w) break;
        px.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4).forEach((v, k) => { out[(yy * w + xx) * 4 + k] = v; });
      }
    }
  }
  return out;
}

module.exports = { decodeBC7, selfCheck };
