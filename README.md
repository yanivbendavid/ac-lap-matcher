# AC Lap Matcher

A local web app for Assetto Corsa that finds cars which should lap close to a chosen car, then writes a Content Manager race-weekend preset with them as AI opponents.

- Spec-based pace estimate (power, weight, type) with a tolerance slider
- 3D car viewer: reads the car's `.kn5` model and textures directly, including BC7 textures (decoded server-side), skin thumbnails, door animations, auto-fit camera, reflective showroom floor, loading placeholder
- Cars whose textures are locked by the mod author fall back to the photo
- Tracks: pick a track and layout next to the car (photo, map and a 3D circuit model from the AI racing line, coloured by AI speed); Send to Content Manager uses both. The first run picks a random track; the last car and track are remembered

## Run

Requires Node.js. Edit the Assetto Corsa path in `server.js` if yours differs, then:

```
node server.js
```

or double-click `Start Lap Matcher.bat`, and open http://localhost:4317.

Or double-click `Lap Matcher App.bat` (Windows, Microsoft Edge) to open it in its own window, without browser tabs or a toolbar. It starts the server if needed (no console window), stops it when the window is closed, and reopens the window at its last size and place (including maximized). It opens in about a second.

Optional address flags: `?layout=classic` (old side-by-side layout, cars and tracks in separate tabs), `?loader=off` (no loading placeholder).
