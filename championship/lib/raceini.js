// Builds AC's cfg/race.ini for one championship round.
'use strict';
const { parseGeo } = require('./content');

function parseIni(txt) {
  const out = {}; const order = [];
  let cur = null;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';')) continue;
    const m = line.match(/^\[(.+)\]$/);
    if (m) { cur = m[1]; if (!out[cur]) { out[cur] = {}; order.push(cur); } continue; }
    if (!cur) continue;
    const i = line.indexOf('=');
    if (i > 0) out[cur][line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { sections: out, order };
}

function writeIni(ini) {
  const lines = [];
  for (const name of ini.order) {
    const s = ini.sections[name];
    if (!s) continue;
    lines.push('[' + name + ']');
    for (const k of Object.keys(s)) lines.push(k + '=' + s[k]);
    lines.push('');
  }
  return lines.join('\r\n');
}

// Weather: CSP weather type (used by Pure / WeatherFX) + a Kunos fallback.
const WEATHER = [
  { id: 'clear', label: 'Clear', csp: 15, kunos: '3_clear' },
  { id: 'few_clouds', label: 'Few clouds', csp: 16, kunos: '4_mid_clear' },
  { id: 'scattered', label: 'Scattered clouds', csp: 17, kunos: '5_light_clouds' },
  { id: 'broken', label: 'Broken clouds', csp: 18, kunos: '6_mid_clouds' },
  { id: 'overcast', label: 'Overcast', csp: 19, kunos: '7_heavy_clouds' },
  { id: 'mist', label: 'Mist', csp: 21, kunos: '2_light_fog' },
  { id: 'fog', label: 'Fog', csp: 20, kunos: '1_heavy_fog' },
  { id: 'light_drizzle', label: 'Light drizzle', csp: 3, kunos: 'sol_31_light_drizzle' },
  { id: 'light_rain', label: 'Light rain', csp: 6, kunos: 'sol_34_light_rain' },
  { id: 'rain', label: 'Rain', csp: 7, kunos: 'sol_35_rain' },
  { id: 'heavy_rain', label: 'Heavy rain', csp: 8, kunos: 'sol_36_heavy_rain' },
  { id: 'thunderstorm', label: 'Thunderstorm', csp: 1, kunos: 'sol_42_thunderstorm' },
];

const NATION_CODES = {
  'Argentina': 'ARG', 'Australia': 'AUS', 'Austria': 'AUT', 'Belgium': 'BEL', 'Brazil': 'BRA', 'Canada': 'CAN',
  'China': 'CHN', 'Czech Republic': 'CZE', 'Denmark': 'DNK', 'Finland': 'FIN', 'France': 'FRA', 'Germany': 'DEU',
  'Great Britain': 'GBR', 'Ireland': 'IRL', 'Israel': 'ISR', 'Italy': 'ITA', 'Japan': 'JPN', 'Mexico': 'MEX',
  'Monaco': 'MCO', 'Netherlands': 'NLD', 'New Zealand': 'NZL', 'Norway': 'NOR', 'Poland': 'POL', 'Portugal': 'PRT',
  'Spain': 'ESP', 'Sweden': 'SWE', 'Switzerland': 'CHE', 'Thailand': 'THA', 'USA': 'USA',
};

// AC's sun: 0 degrees at 13:00, 16 degrees per hour.
function sunAngle(minutesOfDay) {
  const a = 16 * (minutesOfDay / 60 - 13);
  return Math.max(-80, Math.min(80, a)).toFixed(2);
}

// template: parsed current race.ini (keeps the user's CM/Pure/CSP extras).
function buildRaceIni(template, champ, round, track, playerName) {
  const ini = { sections: {}, order: [] };
  const keep = template ? template.order.filter(n => !/^(CAR_\d+|SESSION_\d+)$/.test(n)) : [];
  for (const n of keep) { ini.sections[n] = Object.assign({}, template.sections[n]); ini.order.push(n); }
  const sec = (n) => { if (!ini.sections[n]) { ini.sections[n] = {}; ini.order.push(n); } return ini.sections[n]; };

  for (const n of ['BENCHMARK', 'REPLAY', 'RESTART', 'REMOTE', '__PREVIEW_GENERATION']) sec(n).ACTIVE = '0';
  sec('HEADER').VERSION = '2';
  const ghost = sec('GHOST_CAR');
  Object.assign(ghost, { ENABLED: '0', LOAD: '0', PLAYING: '0', RECORDING: '0' });

  const ents = champ.entrants;
  const player = ents[0];
  const race = sec('RACE');
  Object.assign(race, {
    TRACK: round.track, CONFIG_TRACK: round.layout || '', MODEL: player.car, MODEL_CONFIG: '', SKIN: player.skin,
    CARS: String(ents.length), AI_LEVEL: '100', RACE_LAPS: String(round.laps), FIXED_SETUP: '0', DRIFT_MODE: '0',
    PENALTIES: champ.rules.penalties ? '1' : '0', JUMP_START_PENALTY: String(champ.rules.jumpStart == null ? 1 : champ.rules.jumpStart),
  });

  const w = WEATHER.find(x => x.id === round.weather) || WEATHER[0];
  sec('WEATHER').NAME = w.kunos;
  const temp = Number(round.temperature == null ? 22 : round.temperature);
  Object.assign(sec('TEMPERATURE'), { AMBIENT: String(temp), ROAD: String(Math.round(temp + (w.csp >= 15 && w.csp <= 17 ? 8 : 3))) });

  const light = sec('LIGHTING');
  light.SUN_ANGLE = sunAngle(round.timeOfDay == null ? 14 * 60 : round.timeOfDay);
  light.TIME_MULT = String(champ.rules.timeMult || 1);
  if (!light.CLOUD_SPEED) light.CLOUD_SPEED = '0.200';
  light.__CM_WEATHER_TYPE = String(w.csp);
  // Geotags and time zone belong to the track; drop the old track's ones.
  for (const k of Object.keys(light)) if (/^__TRACK_(GEOTAG|TIMEZONE)/.test(k)) delete light[k];
  if (track && track.geotags && track.geotags.length === 2) {
    const lat = parseGeo(track.geotags[0]), lon = parseGeo(track.geotags[1]);
    if (lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      light.__TRACK_GEOTAG_LAT = String(lat); light.__TRACK_GEOTAG_LONG = String(lon);
    }
  }

  ents.forEach((e, i) => {
    const c = sec('CAR_' + i);
    const nat = e.nationality || '';
    if (i === 0) {
      Object.assign(c, { SETUP: '', SKIN: e.skin, MODEL: '-', MODEL_CONFIG: '', BALLAST: '0', RESTRICTOR: '0',
        DRIVER_NAME: playerName || e.name, NATIONALITY: nat, NATION_CODE: NATION_CODES[nat] || '' });
    } else {
      Object.assign(c, { MODEL: e.car, SKIN: e.skin, SETUP: '', MODEL_CONFIG: '',
        AI_LEVEL: String(e.aiLevel), AI_AGGRESSION: String(e.aiAggression), DRIVER_NAME: e.name,
        BALLAST: '0', RESTRICTOR: '0', NATION_CODE: NATION_CODES[nat] || '', NATIONALITY: nat });
    }
  });

  let s = 0;
  const r = champ.rules;
  if (r.practiceMinutes > 0) Object.assign(sec('SESSION_' + s++), { NAME: 'Practice', DURATION_MINUTES: String(r.practiceMinutes), SPAWN_SET: 'PIT', TYPE: '1' });
  if (r.qualifyingMinutes > 0) Object.assign(sec('SESSION_' + s++), { NAME: 'Qualifying', DURATION_MINUTES: String(r.qualifyingMinutes), SPAWN_SET: 'PIT', TYPE: '2' });
  const rs = sec('SESSION_' + s++);
  Object.assign(rs, { NAME: 'Race', DURATION_MINUTES: '0', SPAWN_SET: 'START', TYPE: '3', LAPS: String(round.laps) });
  if (!(r.qualifyingMinutes > 0)) rs.STARTING_POSITION = String(round.startPosition || Math.ceil(ents.length / 2));
  return writeIni(ini);
}

module.exports = { parseIni, writeIni, buildRaceIni, WEATHER, NATION_CODES, sunAngle };
