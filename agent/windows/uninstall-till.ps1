# Undoes install-till.ps1. Run it through uninstall-till.bat. Safe to run twice.
# -DryRun reports what it would do and changes nothing.

param([switch]$DryRun)
. (Join-Path $PSScriptRoot 'common.ps1')

function Ok([string]$m) { Write-Host "  OK    $m" -ForegroundColor Green }
function Act([scriptblock]$b) { if ($DryRun) { return } & $b }

Write-Host ""
Write-Host "Alterique Till - removing it from this PC" -ForegroundColor White
if ($DryRun) { Write-Host "(dry run: nothing will be changed)" -ForegroundColor Yellow }

$state = $null
if (Test-Path $StateFile) { try { $state = Get-Content -Raw $StateFile | ConvertFrom-Json } catch {} }
$has = { param($n) $state -and ($state.PSObject.Properties.Name -contains $n) }

# Close the till and stop the print agent (only ours, found by their command lines).
foreach ($p in (Get-TillChromeProcess)) { Act { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }
foreach ($p in (Get-AgentLoopProcess) + (Get-AgentProcess)) { Act { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }
Ok "Till window and print agent stopped"

foreach ($l in $DesktopLink, $StartupLink) { if (Test-Path $l) { Act { Remove-Item -Force $l } } }
Ok "Desktop icon removed; nothing starts with Windows any more"

# Power settings back to what they were.
if (& $has 'power') {
  $map = @{ monitor = 'monitor-timeout'; standby = 'standby-timeout'; hibernate = 'hibernate-timeout' }
  foreach ($k in $map.Keys) {
    $v = $state.power.$k
    if ($v -and $null -ne $v.ac) {
      Act { powercfg /change "$($map[$k])-ac" ([int]([math]::Round($v.ac / 60))) | Out-Null }
      Act { powercfg /change "$($map[$k])-dc" ([int]([math]::Round($v.dc / 60))) | Out-Null }
    }
  }
  Ok "Sleep settings put back"
}

function Restore-Reg($path, $name, $stateName, $type) {
  if (-not (& $has $stateName)) { return }
  $old = $state.$stateName
  if ($null -eq $old) { Act { Remove-ItemProperty -Path $path -Name $name -ErrorAction SilentlyContinue } }
  else { Act { Set-ItemProperty -Path $path -Name $name -Value $old -Type $type } }
}
Restore-Reg 'HKCU:\Control Panel\Desktop' 'ScreenSaveActive' 'screenSaveActive' 'String'
Restore-Reg 'HKCU:\Software\Microsoft\TabletTip\1.7' 'EnableDesktopModeAutoInvoke' 'touchKeyboardAuto' 'DWord'
Restore-Reg 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Windows' 'LegacyDefaultPrinterMode' 'legacyDefaultPrinterMode' 'DWord'
Ok "Screen saver, touch keyboard and printer settings put back"

if ((& $has 'defaultPrinter') -and $state.defaultPrinter) {
  try {
    $p = Get-CimInstance Win32_Printer -Filter ("Name='" + ([string]$state.defaultPrinter).Replace("\", "\\").Replace("'", "\'") + "'")
    if ($p) { Act { [void](Invoke-CimMethod -InputObject $p -MethodName SetDefaultPrinter) }; Ok "Default printer back to `"$($state.defaultPrinter)`"" }
  } catch {}
}

# The till's own Chrome profile (it holds the till's sign-in) and the saved state.
if (Test-Path $TillHome) {
  Start-Sleep -Seconds 2   # let Chrome let go of its files
  Act { Remove-Item -Recurse -Force $TillHome -ErrorAction SilentlyContinue }
}
Ok "Till Chrome profile removed"

Write-Host ""
Write-Host "Done. Chrome, Node.js, WhatsApp and the printers are still installed; remove them in Settings > Apps if you no longer need them." -ForegroundColor White
exit 0
