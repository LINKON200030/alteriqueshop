# Sets up the shop's Windows 11 till PC. Run it through install-till.bat (double-click).
# Safe to run again: every step checks first and only changes what is not right yet.
# -DryRun reports what it would do and changes nothing.

param([switch]$DryRun)
. (Join-Path $PSScriptRoot 'common.ps1')

$done = New-Object System.Collections.ArrayList     # what worked
$todo = New-Object System.Collections.ArrayList     # what the owner still has to do by hand
function Ok([string]$m)   { [void]$done.Add($m); Write-Host "  OK    $m" -ForegroundColor Green }
function Todo([string]$m) { [void]$todo.Add($m); Write-Host "  TODO  $m" -ForegroundColor Yellow }
function Step([string]$m) { Write-Host ""; Write-Host $m -ForegroundColor Cyan }
function Act([scriptblock]$b) { if ($DryRun) { return } & $b }

Write-Host ""
Write-Host "Alterique Till - setting up this PC" -ForegroundColor White
if ($DryRun) { Write-Host "(dry run: nothing will be changed)" -ForegroundColor Yellow }

# --- 1. Chrome and Node --------------------------------------------------------
Step "1. Checking Google Chrome and Node.js"
$chrome = Find-Chrome
$node = Find-Node
$missing = @()
if (-not $chrome) { $missing += "Google Chrome is not installed. Download it from https://www.google.com/chrome and install it, then run install-till.bat again." }
if (-not $node) {
  $missing += "Node.js is not installed. Download the LTS version from https://nodejs.org (the big green button), install it with the normal options, then run install-till.bat again."
} else {
  $ver = (& $node --version) 2>$null
  if ($ver -match '^v(\d+)\.' -and [int]$Matches[1] -lt 18) {
    $missing += "Node.js is too old ($ver). Install the LTS version from https://nodejs.org, then run install-till.bat again."
  }
}
if ($missing.Count) {
  Write-Host ""
  Write-Host "Please install these first:" -ForegroundColor Red
  foreach ($m in $missing) { Write-Host "  - $m" -ForegroundColor Red }
  exit 2
}
Ok "Google Chrome found ($chrome)"
Ok "Node.js found ($((& $node --version)))"

# --- 2. The till address ---------------------------------------------------------
Step "2. Reading the till address from agent\.env.agent"
$cfg = Read-AgentConfig
$problems = Get-ConfigProblems $cfg
if ($problems.Count) {
  Write-Host ""
  Write-Host "agent\.env.agent is not filled in yet:" -ForegroundColor Red
  foreach ($p in $problems) { Write-Host "  - $p" -ForegroundColor Red }
  Write-Host ""
  Write-Host "Open $EnvFile in Notepad, fix the lines above, save it, and run install-till.bat again." -ForegroundColor Red
  exit 3
}
$url = Get-TillUrl $cfg
Ok "Till address: $url"
Ok "Roll printer: $($cfg['PRINTER_IP']):$(if ($cfg['PRINTER_PORT']) { $cfg['PRINTER_PORT'] } else { '9100' })"

# Remember how things were before the first install, so uninstall can put them back.
$state = $null
if (Test-Path $StateFile) { try { $state = Get-Content -Raw $StateFile | ConvertFrom-Json } catch { $state = $null } }
$firstRun = $null -eq $state
if ($firstRun) { $state = New-Object PSObject }
function Remember([string]$name, $value) {
  if (-not ($state.PSObject.Properties.Name -contains $name)) { $state | Add-Member -NotePropertyName $name -NotePropertyValue $value }
}
function Get-RegValue($path, $name) { try { return (Get-ItemProperty -Path $path -Name $name -ErrorAction Stop).$name } catch { return $null } }

# --- 3. Desktop icon ---------------------------------------------------------------
Step "3. Desktop icon"
Act { New-Item -ItemType Directory -Force -Path $TillHome | Out-Null }
Act { New-Shortcut -path $DesktopLink -arguments '' -description 'Open the Alterique till' }
Ok "`"Alterique Till`" icon on the desktop (opens the till)"

# --- 4 & 5. Start with Windows: the print agent (minimised), then the till ------------
Step "4. Starting the till and the print agent with Windows"
Act { New-Shortcut -path $StartupLink -arguments '-Startup' -description 'Start the Alterique print agent and till' }
Ok "Print agent (minimised) and till start every time Windows starts, after the till address answers"
Act { Set-ProfilePreferences $url }
Ok "Chrome till profile in $ProfileDir (no `"Restore pages`" message after a power cut; WhatsApp opens without asking)"

# --- 6. No sleep ------------------------------------------------------------------
Step "5. Stopping the PC and screen going to sleep"
function Get-PowerIndex([string]$sub, [string]$setting) {
  try {
    $out = powercfg /query SCHEME_CURRENT $sub $setting 2>$null
    $ac = ($out | Select-String 'Current AC Power Setting Index:\s*0x([0-9a-f]+)').Matches[0].Groups[1].Value
    $dc = ($out | Select-String 'Current DC Power Setting Index:\s*0x([0-9a-f]+)').Matches[0].Groups[1].Value
    return @{ ac = [Convert]::ToInt32($ac, 16); dc = [Convert]::ToInt32($dc, 16) }
  } catch { return $null }
}
Remember 'power' @{ monitor = (Get-PowerIndex 'SUB_VIDEO' 'VIDEOIDLE'); standby = (Get-PowerIndex 'SUB_SLEEP' 'STANDBYIDLE'); hibernate = (Get-PowerIndex 'SUB_SLEEP' 'HIBERNATEIDLE') }
$powerOk = $true
if (-not $DryRun) {
  foreach ($a in 'monitor-timeout-ac', 'monitor-timeout-dc', 'standby-timeout-ac', 'standby-timeout-dc', 'hibernate-timeout-ac', 'hibernate-timeout-dc') {
    powercfg /change $a 0 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { $powerOk = $false }
  }
}
$after = @{ monitor = (Get-PowerIndex 'SUB_VIDEO' 'VIDEOIDLE'); standby = (Get-PowerIndex 'SUB_SLEEP' 'STANDBYIDLE') }
if ($DryRun -or ($powerOk -and $after.monitor.ac -eq 0 -and $after.standby.ac -eq 0)) { Ok "Screen and PC never go to sleep" }
else { Todo "Could not switch off sleep. Settings > System > Power > Screen and sleep: set every box to Never." }
$ssKey = 'HKCU:\Control Panel\Desktop'
Remember 'screenSaveActive' (Get-RegValue $ssKey 'ScreenSaveActive')
Act { Set-ItemProperty -Path $ssKey -Name 'ScreenSaveActive' -Value '0' }
Ok "Screen saver off"

# On-screen keyboard: the PC has no keyboard, so the touch keyboard must appear
# when staff tap a box, even though Windows is in desktop mode.
$ttKey = 'HKCU:\Software\Microsoft\TabletTip\1.7'
Remember 'touchKeyboardAuto' (Get-RegValue $ttKey 'EnableDesktopModeAutoInvoke')
# (Create the key only if it is missing: New-Item -Force on an existing registry key
# empties it, which would wipe the user's other touch-keyboard settings.)
Act { if (-not (Test-Path $ttKey)) { New-Item -Path $ttKey | Out-Null }; Set-ItemProperty -Path $ttKey -Name 'EnableDesktopModeAutoInvoke' -Value 1 -Type DWord }
Ok "Touch keyboard pops up when a box is tapped"

# --- 7. Brother laser as the default printer ------------------------------------------
Step "6. Laser printer"
$winKey = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Windows'
Remember 'legacyDefaultPrinterMode' (Get-RegValue $winKey 'LegacyDefaultPrinterMode')
$printers = @()
try { $printers = @(Get-CimInstance Win32_Printer | Select-Object Name, Default) } catch {}
$brother = $printers | Where-Object { $_.Name -match 'Brother' -and $_.Name -match 'L2445|HL-L2445' } | Select-Object -First 1
if (-not $brother) { $brother = $printers | Where-Object { $_.Name -match 'Brother' } | Select-Object -First 1 }
if ($brother) {
  $previous = ($printers | Where-Object { $_.Default } | Select-Object -First 1).Name
  Remember 'defaultPrinter' $previous
  # Stop Windows choosing the default printer itself (it picks the last one used).
  Act { Set-ItemProperty -Path $winKey -Name 'LegacyDefaultPrinterMode' -Value 1 -Type DWord }
  Act {
    $p = Get-CimInstance Win32_Printer -Filter ("Name='" + $brother.Name.Replace("\", "\\").Replace("'", "\'") + "'")
    [void](Invoke-CimMethod -InputObject $p -MethodName SetDefaultPrinter)
  }
  $nowDefault = $DryRun -or ((Get-CimInstance Win32_Printer | Where-Object { $_.Default }).Name -eq $brother.Name)
  if ($nowDefault) { Ok "`"$($brother.Name)`" is the default printer; Windows will not change it by itself" }
  else { Todo "Could not make `"$($brother.Name)`" the default printer. Settings > Bluetooth & devices > Printers: turn OFF `"Let Windows manage my default printer`", then open the Brother and choose `"Set as default`"." }
} else {
  Todo "The Brother HL-L2445DW is not installed on this PC yet. Install it (Settings > Bluetooth & devices > Printers > Add device), then run install-till.bat again to make it the default."
}

# --- Save what was there before ---------------------------------------------------------
if (-not $DryRun) {   # Remember() never overwrites, so this only ever adds what was there first
  New-Item -ItemType Directory -Force -Path $TillHome | Out-Null
  [IO.File]::WriteAllText($StateFile, ($state | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
}

# --- Things only a person can do ----------------------------------------------------------
Step "7. Roll printer and final checks"
$ip = $cfg['PRINTER_IP']
$port = if ($cfg['PRINTER_PORT']) { [int]$cfg['PRINTER_PORT'] } else { 9100 }
$reach = $false
try { $c = New-Object Net.Sockets.TcpClient; $iar = $c.BeginConnect($ip, $port, $null, $null); $reach = $iar.AsyncWaitHandle.WaitOne(3000) -and $c.Connected; $c.Close() } catch {}
if ($reach) { Ok "Roll printer answers at ${ip}:$port" }
else { Todo "The roll printer did not answer at ${ip}:$port. Check it is on and cabled, and that the router gives it this fixed IP (see GO-LIVE.md)." }
Todo "Windows sign-in: set this PC to sign in by itself after a power cut (GO-LIVE.md, `"Windows`"), or someone must sign in on the touch screen each morning."
Todo "Install WhatsApp from the Microsoft Store and link it to the shop phone, so the WhatsApp buttons work."
Todo "For ONE tap on the desktop icon (Windows needs two by default): File Explorer > ... > Options > General > 'Single-click to open an item'. The till also opens by itself at start-up."
Todo "Restart the PC once and check: the till opens full screen by itself and the agent shows `"Printer ready`" (minimised window)."

Write-Host ""
Write-Host "==================== Finished ====================" -ForegroundColor White
Write-Host "What worked:" -ForegroundColor Green
foreach ($m in $done) { Write-Host "  + $m" }
Write-Host ""
Write-Host "What you still have to do by hand:" -ForegroundColor Yellow
foreach ($m in $todo) { Write-Host "  - $m" }
Write-Host ""
Write-Host "To undo all of this: double-click uninstall-till.bat"
Write-Log ("install-till: done=" + $done.Count + " todo=" + $todo.Count + $(if ($DryRun) { ' (dry run)' } else { '' }))
exit 0
