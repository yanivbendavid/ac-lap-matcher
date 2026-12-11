-- Active only while the Lap Matcher test runner has written active.txt (e.g. "laps=1 car=1").
local cfgFile = __dirname .. '/active.txt'
local active = io.fileExists(cfgFile)
local cfg = active and (io.load(cfgFile) or '') or ''
local targetLaps = tonumber(cfg:match('laps=(%d+)')) or 1
local carIndex = tonumber(cfg:match('car=(%d+)')) or 1
local started, sinceLoad, sinceDone = false, 0, nil
local status = active and 'waiting to start' or 'idle'

function script.update(dt)
  if not active then return end
  sinceLoad = sinceLoad + dt
  if not started and sinceLoad > 2 then
    if ac.tryToStart(true) or not ac.getSim().isInMainMenu then started = true; status = 'running' end
  end
  local car = ac.getCar(carIndex)
  if started and car and car.lapCount >= targetLaps then
    sinceDone = (sinceDone or 0) + dt
    status = 'done, closing'
    if sinceDone > 3 then ac.shutdownAssettoCorsa() end
  end
end

function windowMain()
  ui.text('Lap test: ' .. status)
end
