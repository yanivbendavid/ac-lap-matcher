-- Active only while the Lap Matcher's spin-render script has written active.txt:
--   out=<folder>  frames=<n>  settle=<seconds before first shot>
local cfgFile = __dirname .. '/active.txt'
local active = io.fileExists(cfgFile)
local cfg = active and (io.load(cfgFile) or '') or ''
local outDir = cfg:match('out=([^\r\n]+)')
local frames = tonumber(cfg:match('frames=(%d+)')) or 36
local settle = tonumber(cfg:match('settle=([%d%.]+)')) or 4
local statusFile = __dirname .. '/status.txt'
local t, started, startedAt, shot, busy, wait, doneAt = 0, false, 0, 0, false, 0, nil

local function status(s) io.save(statusFile, s) end
if active then status('loaded') end

local function placeCamera(i)
  local car = ac.getCar(0)
  local s = car.aabbSize
  local r = math.max(s.x, s.z) * 0.95 + 1.6
  local a = i / frames * math.pi * 2 + math.pi * 0.25
  local fwd = vec3(car.look.x, 0, car.look.z):normalize()
  local side = vec3(fwd.z, 0, -fwd.x)
  local center = car.position + vec3(0, s.y * 0.4, 0)
  local pos = center + fwd * (math.cos(a) * r) + side * (math.sin(a) * r) + vec3(0, 0.9, 0)
  ac.setCurrentCamera(ac.CameraMode.Free)
  ac.setCameraPosition(pos)
  ac.setCameraDirection((center - pos):normalize())
  ac.setCameraFOV(38)
end

function script.update(dt)
  if not active then return end
  t = t + dt
  if not started then
    if t > 2 and (ac.tryToStart(true) or not ac.getSim().isInMainMenu) then started = true; startedAt = t; status('started') end
    return
  end
  ac.setAppsHidden(true)
  if doneAt then
    if t - doneAt > 1 then ac.shutdownAssettoCorsa() end
    return
  end
  if t - startedAt < settle then placeCamera(0); return end
  if busy then return end
  placeCamera(shot)
  wait = wait + 1
  if wait < 6 then return end   -- let reflections and temporal effects catch up after moving the camera
  busy = true
  ac.makeScreenshot(string.format('%s/%02d.jpg', outDir, shot), ac.ScreenshotFormat.JPG, function (err)
    if err then status('error ' .. tostring(err)) end
    shot = shot + 1; busy = false; wait = 0
    status('shot ' .. shot)
    if shot >= frames then doneAt = t; status('done ' .. shot) end
  end)
end

function windowMain()
  ui.text(active and ('Spin shot: ' .. shot .. '/' .. frames) or 'Spin shot: idle')
end
