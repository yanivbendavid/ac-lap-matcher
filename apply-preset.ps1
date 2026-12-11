# Opens a Quick Drive preset in Content Manager and presses "Apply" in its
# "Would you like to apply this preset?" dialog. Never presses "Just go" (that would start the race).
param(
  [Parameter(Mandatory = $true)][string]$PresetFile,
  [string]$CmExe = '',
  [int]$TimeoutSec = 20,
  [switch]$NoLaunch,
  [string]$CarName = '',
  [string]$SkinId = '',
  [string]$SkinName = ''
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$AE = [Windows.Automation.AutomationElement]
$presetName = [IO.Path]::GetFileNameWithoutExtension($PresetFile)

if (-not $NoLaunch) {
  if (-not $CmExe) {
    # Content Manager registers itself as the acmanager:// handler; take its exe from there.
    foreach ($k in 'HKCU:\Software\Classes\acmanager\shell\open\command', 'Registry::HKEY_CLASSES_ROOT\acmanager\shell\open\command') {
      try { $cmd = (Get-ItemProperty $k -ErrorAction Stop).'(default)'; if ($cmd -match '^"([^"]+)"') { $CmExe = $Matches[1]; break } } catch {}
    }
  }
  if (-not $CmExe -or -not (Test-Path $CmExe)) { Write-Output 'ERROR: Content Manager not found'; exit 2 }
  Start-Process -FilePath $CmExe -ArgumentList ('"' + $PresetFile + '"')
}

# After "Apply": pick the skin in the drop-down under the car name on the Quick Drive page.
# (Quick Drive presets can't hold a skin; Content Manager keeps each car's selected skin itself.)
function Select-Skin {
  if (-not $SkinId -and -not $SkinName) { return }
  $norm = { param($s) ($s -replace '[^A-Za-z0-9]', '').ToLowerInvariant() }
  $want = @((& $norm $SkinName), (& $norm $SkinId)) | Where-Object { $_ }
  $deadline2 = (Get-Date).AddSeconds(8)
  while ((Get-Date) -lt $deadline2) {
    Start-Sleep -Milliseconds 300
    $w = $AE::RootElement.FindFirst([Windows.Automation.TreeScope]::Children, (New-Object Windows.Automation.PropertyCondition($AE::NameProperty, 'Content Manager')))
    if (-not $w) { continue }
    # The car's name, then the first drop-down just below it (the skin list).
    $label = $w.FindFirst([Windows.Automation.TreeScope]::Descendants, (New-Object Windows.Automation.AndCondition(
      (New-Object Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [Windows.Automation.ControlType]::Text)),
      (New-Object Windows.Automation.PropertyCondition($AE::NameProperty, $CarName)))))
    if (-not $label -or $label.Current.IsOffscreen) { continue }
    $lr = $label.Current.BoundingRectangle
    $combos = $w.FindAll([Windows.Automation.TreeScope]::Descendants, (New-Object Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [Windows.Automation.ControlType]::ComboBox)))
    $cb = $combos | Where-Object { $r = $_.Current.BoundingRectangle; -not [double]::IsInfinity($r.X) -and [Math]::Abs($r.X - $lr.X) -lt 20 -and ($r.Y - $lr.Bottom) -ge -2 -and ($r.Y - $lr.Bottom) -lt 60 } | Sort-Object { $_.Current.BoundingRectangle.Y } | Select-Object -First 1
    if (-not $cb) { continue }
    $ec = $cb.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    $ec.Expand(); Start-Sleep -Milliseconds 400
    $items = $cb.FindAll([Windows.Automation.TreeScope]::Descendants, (New-Object Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [Windows.Automation.ControlType]::ListItem)))
    $hit = $null
    foreach ($k in $want) { $hit = $items | Where-Object { (& $norm $_.Current.Name) -eq $k } | Select-Object -First 1; if ($hit) { break } }
    if ($hit) { $hit.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select() }
    try { $ec.Collapse() } catch {}
    if ($hit) { Write-Output 'SKIN:OK' } else { Write-Output 'SKIN:NOTFOUND' }
    return
  }
  Write-Output 'SKIN:NOCAR'
}

$deadline = (Get-Date).AddSeconds($TimeoutSec)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 400
  # The dialog lives inside Content Manager's main window, which is titled "Content Manager".
  $topCond = New-Object Windows.Automation.PropertyCondition($AE::NameProperty, 'Content Manager')
  $wins = $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $topCond)
  if ($true) {
    foreach ($w in $wins) {
      $winCond = New-Object Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [Windows.Automation.ControlType]::Window)
      foreach ($dlg in $w.FindAll([Windows.Automation.TreeScope]::Descendants, $winCond)) {
        $n = $dlg.Current.Name
        # Title looks like "Name: <preset>`n`nWould you like to apply this preset?"
        if ($n -and $n.Contains($presetName) -and $n.Contains('apply this preset')) {
          $btnCond = New-Object Windows.Automation.AndCondition(
            (New-Object Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [Windows.Automation.ControlType]::Button)),
            (New-Object Windows.Automation.PropertyCondition($AE::NameProperty, 'Apply')))
          $btn = $dlg.FindFirst([Windows.Automation.TreeScope]::Descendants, $btnCond)
          if ($btn) {
            $btn.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
            Write-Output 'APPLIED'
            if ($CarName) { try { Select-Skin } catch { Write-Output ('SKIN:ERROR ' + $_) } }
            exit 0
          }
        }
      }
    }
  }
}
Write-Output 'ERROR: Content Manager did not show the apply dialog in time'
exit 1
