# AC Lap Matcher

A local web app for Assetto Corsa that finds cars which should lap close to a chosen car, then writes a Content Manager race-weekend preset with them as AI opponents.

- Spec-based pace estimate (power, weight, type) with a tolerance slider
- 3D car viewer: reads the car's `.kn5` model and textures directly, including BC7 textures (decoded server-side), skin thumbnails, door animations, auto-fit camera, reflective showroom floor, loading placeholder
- Cars whose textures are locked by the mod author fall back to the photo

## Run

Requires Node.js. Edit the Assetto Corsa path in `server.js` if yours differs, then:

```
node server.js
```

or double-click `Start Lap Matcher.bat`, and open http://localhost:4317.

Optional address flags: `?layout=classic` (old side-by-side layout), `?loader=off` (no loading placeholder).
