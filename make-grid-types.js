// Writes "Similar pace" grid types for Content Manager (Drive > Single > Grid type).
// They use the same pace estimate as the Lap Matcher (server.js), written in Lua for CM's grid scripts.
// Run: node make-grid-types.js   (re-run after changing the coefficients below)
const fs = require('fs'), path = require('path');

const COEF = { logPw: 0.157, open: -0.089, proto: -0.076, race: -0.070, drift: 0.0, age: 0.133 }; // keep in sync with server.js
const OUT = path.join(process.env.LOCALAPPDATA, 'AcTools Content Manager', 'Data (User)', 'Grid Types');
const TOLERANCES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const lua = (tol, sameType) => `
local TOL = ${tol / 100}
local SAME_TYPE = ${sameType ? 'true' : 'false'}

local function lower(s) if s == nil then return '' end return string.lower(tostring(s)) end
local function has(s, words) for _, w in ipairs(words) do if string.find(s, w, 1, true) then return true end end return false end
local function hasWord(s, words) for _, w in ipairs(words) do if string.find(s, '%f[%w]' .. w .. '%f[%W]') then return true end end return false end

-- class, name and all tags as one lowercase string
local function describe(car)
  local t = lower(car.CarClass) .. ' ' .. lower(car.DisplayName)
  car.Tags:FirstOrDefault(function (x) t = t .. ' ' .. lower(x); return false end)
  return t
end

local function carType(car)
  local t = describe(car)
  if has(t, { 'open wheel', 'openwheel', 'open-wheel', 'open_wheel', 'formula', 'indy', 'single seater', 'single-seater' }) or hasWord(t, { 'f1', 'f2', 'f3' }) then return 'open' end
  if has(t, { 'lmp', 'lmh', 'lmdh', 'prototype', 'gtp', 'group c', 'dpi', 'hypercar' }) then return 'proto' end
  if string.find(lower(car.CarClass), 'race', 1, true) or has(t, { 'slick', 'gt3', 'gt2', 'gte', 'gt4', 'gt1', 'dtm', 'touring', 'tcr', 'cup', 'btcc', 'nascar', 'rally' }) then return 'race' end
  return 'road'
end

-- relative lap time estimate (lower = faster); nil when specs are missing or unrealistic
local function pace(car)
  local bhp = numutils.numvalue(car.SpecsBhp)
  local kg = numutils.numvalue(car.SpecsWeight)
  if bhp == nil or kg == nil or bhp <= 20 or kg <= 200 then return nil, nil end
  local pw = kg / bhp
  if pw < 0.8 or pw > 25 then return nil, nil end
  local ty = carType(car)
  local age = 0.3
  if car.Year ~= nil then age = math.max(0, math.min(1, (2020 - car.Year) / 60)) end
  local x = ${COEF.logPw} * math.log(pw) + ${COEF.age} * age
  if ty == 'open' then x = x + (${COEF.open}) elseif ty == 'proto' then x = x + (${COEF.proto}) elseif ty == 'race' then x = x + (${COEF.race}) end
  if string.find(describe(car), 'drift', 1, true) then x = x + (${COEF.drift}) end
  return math.exp(x), ty
end

local selectedPace, selectedType = pace(selected)
if selectedPace == nil then
  error('Selected car has missing or unrealistic power/weight in its specs')
end

return function (tested)
  local p, ty = pace(tested)
  if p == nil then return false end
  if SAME_TYPE and ty ~= selectedType then return false end
  return math.abs(p / selectedPace - 1) <= TOL
end`;

const group = sameType => TOLERANCES.map(t => ({ name: `±${t}%`, script: lua(t, sameType) }));
fs.mkdirSync(OUT, { recursive: true });
const files = {
  'Similar Pace (Lap Matcher).json': group(false),
  'Similar Pace, Same Type (Lap Matcher).json': group(true),
};
for (const [name, data] of Object.entries(files)) {
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(data, null, 2));
  console.log('Wrote', path.join(OUT, name));
}
