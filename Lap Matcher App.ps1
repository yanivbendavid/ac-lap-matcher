# Opens the Lap Matcher in its own window (no browser tabs or toolbar).
# Starts the server if it isn't running, and stops it again when the window is closed.
# The window opens at the size and place it had when it was last closed.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $here 'Lap Matcher App.log'
trap { "$(Get-Date -f s) ERROR: $_" | Out-File -Append -Encoding utf8 $log; break }
"$(Get-Date -f s) start" | Out-File -Encoding utf8 $log

$port = 4317
$url  = "http://localhost:$port/"
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$dataDir = Join-Path $env:LOCALAPPDATA 'AC Lap Matcher'
$profileDir = Join-Path $dataDir 'window'
$sizeFile = Join-Path $dataDir 'window-size.txt'

# Quick check: a normal connect to a closed port takes Windows about 2 seconds to give up.
function Test-Up { $c = New-Object Net.Sockets.TcpClient; try { $c.ConnectAsync('127.0.0.1', $port).Wait(150) -and $c.Connected } catch { $false } finally { $c.Close() } }

$server = $null
if (-not (Test-Up)) {
  $env:NO_OPEN = '1'   # the server would otherwise also open your default browser
  $server = Start-Process node -ArgumentList 'server.js' -WorkingDirectory $here -WindowStyle Hidden -PassThru
  for ($i = 0; $i -lt 300 -and -not (Test-Up); $i++) { Start-Sleep -Milliseconds 50 }
}

# Last size and place: "x y width height maximized", e.g. "60 40 1600 950 0".
$x = 60; $y = 40; $w = 1600; $h = 950; $max = $false
if (Test-Path $sizeFile) {
  $v = (Get-Content $sizeFile -Raw).Trim() -split '\s+' | ForEach-Object { [int]$_ }
  if ($v.Count -ge 4 -and $v[2] -ge 400 -and $v[3] -ge 300) { $x, $y, $w, $h = $v[0..3]; $max = $v.Count -ge 5 -and $v[4] -eq 1 }
}
$edgeArgs = @("--app=$url", "--user-data-dir=`"$profileDir`"", '--no-first-run', '--no-default-browser-check')
# Edge only opens maximized straight away when it is given no size, so the size to return to is set once the window is up.
if ($max) { $edgeArgs += '--start-maximized' } else { $edgeArgs += "--window-size=$w,$h", "--window-position=$x,$y" }
# Its own Edge profile, so the window is a separate Edge that we can wait for (and your normal Edge is untouched).
$win = Start-Process $edge -ArgumentList $edgeArgs -PassThru

# Window size tracking (set up after Edge has started, so it does not delay the window).
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class LmWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct PLACEMENT { public int length, flags, showCmd; public POINT minPos, maxPos; public RECT normal; }
  [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr h, ref PLACEMENT p);
  [DllImport("user32.dll")] public static extern bool SetWindowPlacement(IntPtr h, ref PLACEMENT p);
}
'@


# While the window is open, note its size and place every second (it can't be read once it's closed).
$last = $null; $needMax = $max   # set the un-maximized size of a window that opened maximized
while (-not $win.HasExited) {
  Start-Sleep -Seconds 1
  try {
    $win.Refresh(); $hwnd = $win.MainWindowHandle
    if ($needMax -and $hwnd -ne [IntPtr]::Zero) {
      $pl = New-Object LmWin+PLACEMENT; $pl.length = [Runtime.InteropServices.Marshal]::SizeOf($pl)
      if ([LmWin]::GetWindowPlacement($hwnd, [ref]$pl)) { $n = New-Object LmWin+RECT; $n.L = $x; $n.T = $y; $n.R = $x + $w; $n.B = $y + $h; $pl.normal = $n; $pl.showCmd = 3; [LmWin]::SetWindowPlacement($hwnd, [ref]$pl) | Out-Null }
      $needMax = $false; $last = "$x $y $w $h 1"; continue
    }
    if ($hwnd -ne [IntPtr]::Zero -and -not [LmWin]::IsIconic($hwnd)) {
      $r = New-Object LmWin+RECT
      if ([LmWin]::GetWindowRect($hwnd, [ref]$r)) {
        if ([LmWin]::IsZoomed($hwnd)) { $now = if ($last) { ($last -split ' ')[0..3] -join ' ' } else { "$x $y $w $h" }; $now += ' 1' }
        else { $now = "$($r.L) $($r.T) $($r.R - $r.L) $($r.B - $r.T) 0" }
        $p = $now -split " "; if ([int]$p[2] -lt 400 -or [int]$p[3] -lt 300) { continue }   # skip odd sizes caught mid-animation
        if ($now -ne $last) { $last = $now; New-Item -ItemType Directory -Force $dataDir | Out-Null; Set-Content -Path $sizeFile -Value $now -Encoding ascii }
      }
    }
  } catch {}
}
if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
