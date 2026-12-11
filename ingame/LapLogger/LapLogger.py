# LapLogger: writes every car's completed laps to laps.txt (used by the Lap Matcher's AI lap test).
import ac, acsys, time
PATH = 'apps/python/LapLogger/laps.txt'
seen = {}

def log(line):
    try:
        with open(PATH, 'a') as f:
            f.write(line + '\n')
    except Exception:
        pass

def acMain(ac_version):
    app = ac.newApp('LapLogger')
    ac.setSize(app, 160, 40)
    log('START %d cars=%d track=%s' % (int(time.time()), ac.getCarsCount(), ac.getTrackName(0)))
    return 'LapLogger'

def acUpdate(dt):
    try:
        for i in range(ac.getCarsCount()):
            n = ac.getCarState(i, acsys.CS.LapCount)
            if i not in seen:
                seen[i] = n
            elif n != seen[i]:
                seen[i] = n
                log('LAP car=%d model=%s lap=%d last_ms=%d best_ms=%d' % (
                    i, ac.getCarName(i), n,
                    ac.getCarState(i, acsys.CS.LastLap), ac.getCarState(i, acsys.CS.BestLap)))
    except Exception as e:
        log('ERR %s' % e)
