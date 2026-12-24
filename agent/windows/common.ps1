# Shared by install-till.ps1, start-till.ps1 and uninstall-till.ps1.
# Windows PowerShell 5.1 (built into Windows 11). Nothing to install.

$ErrorActionPreference = 'Stop'

$AgentDir   = Split-Path -Parent $PSScriptRoot            # ...\agent
$RepoDir    = Split-Path -Parent $AgentDir                 # ...\alteriqueshop
$EnvFile    = Join-Path $AgentDir '.env.agent'
$IconFile   = Join-Path $PSScriptRoot 'alterique.ico'
$LaunchVbs  = Join-Path $PSScriptRoot 'start-till.vbs'
$AgentBat   = Join-Path $AgentDir 'start-printer-agent.bat'
$TillHome   = Join-Path $env:LOCALAPPDATA 'AlteriqueTill'
$ProfileDir = Join-Path $TillHome 'chrome-profile'
$StateFile  = Join-Path $TillHome 'install-state.json'
$LogFile    = Join-Path $TillHome 'till.log'
$ShortcutName = 'Alterique Till.lnk'
$DesktopLink  = Join-Path ([Environment]::GetFolderPath('Desktop')) $ShortcutName
$StartupLink  = Join-Path ([Environment]::GetFolderPath('Startup')) $ShortcutName

# The flags the till always runs with.
#   --kiosk               full screen, no address bar or tabs
#   --kiosk-printing      window.print() goes straight to the default printer (the Brother)
#   --force-device-scale-factor=1.25   the 15.6" screen: 1920x1080 shows as 1536x864
#   --hide-crash-restore-bubble / --disable-session-crashed-bubble  no "Restore pages?" after a power cut
$ChromeFlags = @(
  '--kiosk', '--kiosk-printing', '--no-first-run', '--disable-pinch', '--overscroll-history-navigation=0',
  '--force-device-scale-factor=1.25', "--user-data-dir=`"$ProfileDir`"",
  '--no-default-browser-check', '--hide-crash-restore-bubble', '--disable-session-crashed-bubble',
  '--noerrdialogs', '--disable-features=Translate,TranslateUI', '--autoplay-policy=no-user-gesture-required'
)

function Write-Log([string]$msg) {
  if ($DryRun) { return }
  try {
    New-Item -ItemType Directory -Force -Path $TillHome | Out-Null
    Add-Content -Path $LogFile -Value ("{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg) -Encoding UTF8
  } catch {}
}

# agent\.env.agent as a hashtable (same format the print agent reads).
function Read-AgentConfig {
  $cfg = @{}
  if (-not (Test-Path $EnvFile)) { return $null }
  foreach ($raw in Get-Content -Path $EnvFile -Encoding UTF8) {
    $line = $raw.Trim()
    if (-not $line -or $line.StartsWith('#')) { continue }
    $eq = $line.IndexOf('=')
    if ($eq -lt 1) { continue }
    $key = $line.Substring(0, $eq).Trim()
    $val = $line.Substring($eq + 1).Trim()
    if ($val.Length -ge 2 -and $val.StartsWith('"') -and $val.EndsWith('"')) { $val = $val.Substring(1, $val.Length - 2) }
    $cfg[$key] = $val
  }
  return $cfg
}

# What is still missing from agent\.env.agent, in plain words. Empty when it is complete.
function Get-ConfigProblems($cfg) {
  $problems = @()
  if ($null -eq $cfg) {
    return @("The file agent\.env.agent does not exist. Copy agent\.env.agent.example to agent\.env.agent and fill it in.")
  }
  $url = [string]$cfg['APP_URL']
  if (-not $url) { $problems += 'APP_URL is empty. Put the till address in it, e.g. APP_URL="https://alterique-till.vercel.app".' }
  elseif ($url -notmatch '^https?://[^\s/]+') { $problems += "APP_URL is not a web address: $url" }
  elseif ($url -match 'your-app-url|example') { $problems += 'APP_URL is still the example. Put the real till address in it.' }
  $token = [string]$cfg['PRINT_AGENT_TOKEN']
  if (-not $token -or $token -match 'paste-the-same|long-random-string') { $problems += 'PRINT_AGENT_TOKEN is empty or still the example. Use the same value as PRINT_AGENT_TOKEN on Vercel.' }
  $ip = [string]$cfg['PRINTER_IP']
  if (-not $ip) { $problems += 'PRINTER_IP is empty. Put the roll printer''s fixed IP address in it, e.g. PRINTER_IP="192.168.1.50".' }
  elseif ($ip -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { $problems += "PRINTER_IP is not an IP address: $ip" }
  return $problems
}

function Get-TillUrl($cfg) { return ([string]$cfg['APP_URL']).TrimEnd('/') }

function Find-Chrome {
  $candidates = @(
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
  foreach ($key in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe') {
    try { $candidates += (Get-ItemProperty -Path $key -ErrorAction Stop).'(default)' } catch {}
  }
  foreach ($c in $candidates) { if ($c -and (Test-Path $c)) { return $c } }
  return $null
}

function Find-Node {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $p = Join-Path $env:ProgramFiles 'nodejs\node.exe'
  if (Test-Path $p) { return $p }
  return $null
}

# Is the print agent already running? (node.exe with print-agent.mjs on its command line)
function Get-AgentProcess {
  try {
    return @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*print-agent.mjs*' })
  } catch { return @() }
}
# The cmd.exe window that keeps restarting it.
function Get-AgentLoopProcess {
  try {
    return @(Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -like '*start-printer-agent.bat*' })
  } catch { return @() }
}

function Get-TillChromeProcess {
  try {
    $needle = '*' + $ProfileDir + '*'
    return @(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like $needle })
  } catch { return @() }
}

# Chrome remembers a crash or power cut in the profile and then offers "Restore
# pages?". Mark the last exit as clean before every start, and allow the till to
# open WhatsApp and text messages (the desktop apps) without asking each time.
function Set-ProfilePreferences([string]$tillUrl) {
  $defaultDir = Join-Path $ProfileDir 'Default'
  New-Item -ItemType Directory -Force -Path $defaultDir | Out-Null
  $prefFile = Join-Path $defaultDir 'Preferences'
  $prefs = $null
  if (Test-Path $prefFile) {
    # If Chrome's file cannot be read here, leave it exactly as it is rather than
    # replacing it with a handful of settings (the till still opens; at worst
    # Chrome shows its "Restore pages?" bubble once).
    try { $prefs = Get-Content -Raw -Path $prefFile -Encoding UTF8 | ConvertFrom-Json } catch { Write-Log "Chrome Preferences not readable; left unchanged"; return }
    if ($null -eq $prefs) { return }
  }
  if ($null -eq $prefs) { $prefs = New-Object PSObject }

  function Ensure($obj, [string]$name) {
    if (-not ($obj.PSObject.Properties.Name -contains $name) -or $null -eq $obj.$name) {
      $obj | Add-Member -NotePropertyName $name -NotePropertyValue (New-Object PSObject) -Force
    }
    return $obj.$name
  }
  function SetValue($obj, [string]$name, $value) { $obj | Add-Member -NotePropertyName $name -NotePropertyValue $value -Force }

  $prof = Ensure $prefs 'profile'
  SetValue $prof 'exit_type' 'Normal'
  SetValue $prof 'exited_cleanly' $true
  $session = Ensure $prefs 'session'
  SetValue $session 'restore_on_startup' 4   # open the till address, never the last session
  SetValue $prefs 'credentials_enable_service' $false      # no "save password?" bubble
  $pm = Ensure $prefs 'password_manager'
  SetValue $pm 'enabled' $false
  $tr = Ensure $prefs 'translate'
  SetValue $tr 'enabled' $false
  $ph = Ensure $prefs 'protocol_handler'
  $pairs = Ensure $ph 'allowed_origin_protocol_pairs'
  $origin = ([Uri]$tillUrl).GetLeftPart([UriPartial]::Authority)
  $mine = New-Object PSObject
  SetValue $mine 'whatsapp' $true
  SetValue $mine 'sms' $true
  SetValue $mine 'tel' $true
  SetValue $mine 'mailto' $true
  SetValue $pairs $origin $mine

  $json = $prefs | ConvertTo-Json -Depth 50 -Compress
  [IO.File]::WriteAllText($prefFile, $json, (New-Object Text.UTF8Encoding $false))
}

function New-Shortcut([string]$path, [string]$arguments, [string]$description) {
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut($path)
  $lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
  $lnk.Arguments = ('"{0}" {1}' -f $LaunchVbs, $arguments).Trim()
  $lnk.WorkingDirectory = $AgentDir
  $lnk.IconLocation = "$IconFile,0"
  $lnk.Description = $description
  $lnk.Save()
}
