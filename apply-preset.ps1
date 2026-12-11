# Opens a Quick Drive preset in Content Manager and presses "Apply" in its
# "Would you like to apply this preset?" dialog. Never presses "Just go" (that would start the race).
param(
  [Parameter(Mandatory = $true)][string]$PresetFile,
  [string]$CmExe = '',
  [int]$TimeoutSec = 20,
  [switch]$NoLaunch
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
            exit 0
          }
        }
      }
    }
  }
}
Write-Output 'ERROR: Content Manager did not show the apply dialog in time'
exit 1
