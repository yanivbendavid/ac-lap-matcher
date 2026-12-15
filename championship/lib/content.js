// Reads Assetto Corsa content (cars, tracks, skins) with a cache.
'use strict';
const fs = require('fs');
const path = require('path');

// AC mod json files are often sloppy: trailing commas, numbers like 07,
// raw newlines in strings, ANSI encoding. Parse them leniently.
function readText(file) {
  const buf = fs.readFileSync(file);
  let txt = buf.toString('utf8');
  if (txt.includes('�')) txt = buf.toString('latin1');
  return txt.replace(/^﻿/, '');
}

function lenientJson(txt) {
  try { return JSON.parse(txt); } catch (e) { /* fall through */ }
  let t = txt.replace(/[\x00-\x1f]/g, ' ')
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/:\s*0(\d+)\s*([,}])/g, ': "0$1"$2');
  try { return JSON.parse(t); } catch (e) { /* fall through */ }
  // Last resort: pull out simple "key": "value" pairs.
  const out = {};
  const re = /"([A-Za-z_]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(t))) if (!(m[1] in out)) out[m[1]] = m[2];
  return out;
}

function readJson(file) {
  try { return lenientJson(readText(file)); } catch (e) { return null; }
}

function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }
function exists(p) { try { fs.accessSync(p); return true; } catch (e) { return false; } }
function str(v) { return v == null ? '' : String(v).trim(); }

function scanCars(acRoot) {
  const dir = path.join(acRoot, 'content', 'cars');
  const cars = [];
  for (const id of fs.readdirSync(dir)) {
    const ui = path.join(dir, id, 'ui', 'ui_car.json');
    if (!exists(ui)) continue;
    const j = readJson(ui) || {};
    cars.push({ id, name: str(j.name) || id, brand: str(j.brand), cls: str(j.class), year: str(j.year) });
  }
  cars.sort((a, b) => a.name.localeCompare(b.name));
  return cars;
}

function trackInfo(j, id, layout) {
  const pit = parseInt(str(j.pitboxes), 10);
  return {
    id, layout: layout || '', name: str(j.name) || (layout ? id + ' ' + layout : id),
    country: str(j.country), city: str(j.city), length: str(j.length),
    pitboxes: isNaN(pit) ? 0 : pit, geotags: Array.isArray(j.geotags) ? j.geotags.map(str) : [],
  };
}

function scanTracks(acRoot) {
  const dir = path.join(acRoot, 'content', 'tracks');
  const tracks = [];
  for (const id of fs.readdirSync(dir)) {
    const uiDir = path.join(dir, id, 'ui');
    if (!isDir(uiDir)) continue;
    const base = path.join(uiDir, 'ui_track.json');
    let layouts = 0;
    for (const sub of fs.readdirSync(uiDir)) {
      const f = path.join(uiDir, sub, 'ui_track.json');
      // A layout needs its own folder next to the track's models.
      if (exists(f) && isDir(path.join(dir, id, sub))) {
        tracks.push(trackInfo(readJson(f) || {}, id, sub));
        layouts++;
      }
    }
    // The main layout (no layout folder) is raceable when the track root has its own data folder,
    // even if mods added extra layouts next to it (e.g. Kunos Imola plus F1 2020-2025 layouts).
    if (exists(base) && (!layouts || isDir(path.join(dir, id, 'data')))) tracks.push(trackInfo(readJson(base) || {}, id, ''));
  }
  tracks.sort((a, b) => a.name.localeCompare(b.name));
  return tracks;
}

function listSkins(acRoot, carId) {
  const dir = path.join(acRoot, 'content', 'cars', carId, 'skins');
  if (!isDir(dir)) return [];
  return fs.readdirSync(dir).filter(s => isDir(path.join(dir, s))).map(s => {
    const j = readJson(path.join(dir, s, 'ui_skin.json')) || {};
    return { id: s, name: str(j.skinname) || s, number: str(j.number), team: str(j.team), driver: str(j.drivername), country: str(j.country) };
  });
}

function loadContent(acRoot, cacheFile, force) {
  if (!force && exists(cacheFile)) {
    try {
      const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (c.acRoot === acRoot && c.version === 1) return c;
    } catch (e) { /* rescan */ }
  }
  const c = { version: 1, acRoot, scanned: new Date().toISOString(), cars: scanCars(acRoot), tracks: scanTracks(acRoot) };
  fs.writeFileSync(cacheFile, JSON.stringify(c));
  return c;
}

// "45° 30′ 09″ N" / "45.5 N" / "-73.5" -> decimal degrees, or null.
function parseGeo(s) {
  if (!s) return null;
  const neg = /[SW]/i.test(s) || /^\s*-/.test(s);
  const nums = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!nums.length) return null;
  const v = nums[0] + (nums[1] || 0) / 60 + (nums[2] || 0) / 3600;
  return neg ? -v : v;
}

module.exports = { loadContent, listSkins, readJson, lenientJson, parseGeo, exists };
