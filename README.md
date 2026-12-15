# AC Lap Matcher

A local web app for Assetto Corsa that finds cars which should lap close to a chosen car, then writes a Content Manager race-weekend preset with them as AI opponents.

- Spec-based pace estimate (power, weight, type) with a tolerance slider
- 3D car viewer: reads the car's `.kn5` model and textures directly, including BC7 textures (decoded server-side), skin thumbnails, door animations, auto-fit camera, reflective showroom floor, loading placeholder
- Cars whose textures are locked by the mod author fall back to the photo
- Tracks: pick a track and layout next to the car (photo, map and a 3D circuit model from the AI racing line, coloured by AI speed); Send to Content Manager uses both. The first run picks a random track; the last car and track are remembered
- Championship (🏁 button, `/champ/`): multi-round seasons with the same named AI drivers every round. Pick the car(s), tracks, laps, weather, time of day, AI strength and the points system (F1 25-18-15-12-10-8-6-4-2-1 by default; others or custom). **Start race** writes `cfg/race.ini` and starts `acs.exe`; when the game closes, `out/race_out.json` is read and points are added. Standings (wins, podiums, per-round finishes, position changes, points chart), race results and calendar. A race quit early is held for you to keep or throw away, since AC guesses the order then. "Start a championship" in the matcher opens a new season with the chosen car and the closest-pace cars as the field. Data: `Documents/Assetto Corsa/ac-championship/`. Tests: `node --test championship/tests/champ.test.js`

## Run

Requires Node.js. Edit the Assetto Corsa path in `server.js` if yours differs, then:

```
node server.js
```

or double-click `Start Lap Matcher.bat`, and open http://localhost:4317.

Or double-click `Lap Matcher App.bat` (Windows, Microsoft Edge) to open it in its own window, without browser tabs or a toolbar. It starts the server if needed (no console window), stops it when the window is closed, and reopens the window at its last size and place (including maximized). It opens in about a second.

Optional address flags: `?layout=classic` (old side-by-side layout, cars and tracks in separate tabs), `?loader=off` (no loading placeholder).
