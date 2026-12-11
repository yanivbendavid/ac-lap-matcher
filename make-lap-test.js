// Builds a Content Manager Quick Drive preset for an AI lap test:
// a short race where every test car is driven by the AI at the same strength,
// so their real lap times can be compared with the Lap Matcher's estimates.
// Usage: node make-lap-test.js <track/layout> <laps> <playerCar> <aiCar1> <aiCar2> ...
const fs = require('fs'), path = require('path');

const [track, laps, player, ...aiCars] = process.argv.slice(2);
if (!track || !laps || !player || aiCars.length < 1) {
  console.error('Usage: node make-lap-test.js <track/layout> <laps> <playerCar> <aiCar1> [aiCar2 ...]');
  process.exit(1);
}
const dir = path.join(process.env.LOCALAPPDATA, 'AcTools Content Manager', 'Presets', 'Quick Drive');
let tpl = {};
try { tpl = JSON.parse(fs.readFileSync(path.join(dir, 'ybd.cmpreset'), 'utf8')); } catch {}

const grid = {
  ModeId: 'manual', FilterValue: null, SequentialSkins: true,
  CarIds: aiCars, ShuffleCandidates: false, VarietyLimitation: 0,
  OpponentsNumber: aiCars.length,
  StartingPosition: aiCars.length + 1,          // player starts last, out of the way
  AiLevel: 100, AiLevelMin: 100, AiLevelArrangeRandom: 0, AiLevelArrangeReverse: false, AiLevelArrangePowerRatio: false,
  AiAggression: 0, AiAggressionMin: 0, AiAggressionArrangeRandom: 0, AiAggressionArrangeReverse: false,
};
const preset = Object.assign({}, tpl, {
  Mode: '/Pages/Drive/QuickDrive_Race.xaml',
  ModeData: JSON.stringify({ Penalties: false, JumpStartPenalty: 0, LapsNumber: +laps, RaceGridSerialized: JSON.stringify(grid), Version: 2 }),
  CarId: player,
  TrackId: track,
  RealConditions: false,
  Temperature: 24,
  Time: 13 * 3600,          // 13:00, fixed
  TimeMultipler: 1,
});
const name = 'Lap Test';
const file = path.join(dir, name + '.cmpreset');
fs.writeFileSync(file, JSON.stringify(preset));
console.log(file);
