# Opens the Alterique till. Run by the "Alterique Till" icon on the desktop and,
# with -Startup, every time Windows starts (Startup folder).
#
#   1. (-Startup) starts the print agent, minimised, unless it is already running.
#   2. Waits until the till address answers, showing a full-screen "Starting the
#      till..." message meanwhile, so staff never see a browser error page.
#   3. Opens Chrome full screen (kiosk) on the till, in its own profile.
#
# Installed by install-till.bat. Safe to run any number of times: if the till is
# already open it does not open a second one.

param([switch]$Startup, [switch]$DryRun)
. (Join-Path $PSScriptRoot 'common.ps1')

$cfg = Read-AgentConfig
$problems = Get-ConfigProblems $cfg
if ($problems.Count) {
  Write-Log ("start-till: config incomplete: " + ($problems -join ' | '))
  Add-Type -AssemblyName PresentationFramework
  [void][System.Windows.MessageBox]::Show(("The till is not set up yet:`n`n- " + ($problems -join "`n- ") + "`n`nFix agent\.env.agent, then run install-till.bat again."), 'Alterique Till')
  exit 1
}
$url = Get-TillUrl $cfg
$chrome = Find-Chrome
if (-not $chrome) {
  Write-Log 'start-till: Chrome not found'
  Add-Type -AssemblyName PresentationFramework
  [void][System.Windows.MessageBox]::Show("Google Chrome is not installed. Install it from google.com/chrome, then tap the Alterique Till icon again.", 'Alterique Till')
  exit 1
}

# 1. The print agent (it copes with the network being down by itself).
if ($Startup) {
  if ((Get-AgentProcess).Count -eq 0 -and (Get-AgentLoopProcess).Count -eq 0) {
    Write-Log 'start-till: starting print agent'
    if (-not $DryRun) {
      Start-Process -FilePath (Join-Path $env:WINDIR 'System32\cmd.exe') -ArgumentList '/c', "`"$AgentBat`"" -WorkingDirectory $AgentDir -WindowStyle Minimized
    }
  } else {
    Write-Log 'start-till: print agent already running'
  }
}

# Already open? Then there is nothing to do (a second kiosk window would cover it).
if ((Get-TillChromeProcess).Count -gt 0) {
  Write-Log 'start-till: till already open'
  exit 0
}

# 2. Wait for the till address to answer.
function Test-Till {
  try {
    $r = Invoke-WebRequest -Uri "$url/login" -UseBasicParsing -TimeoutSec 8 -MaximumRedirection 0 -ErrorAction Stop
    return $r.StatusCode -lt 500
  } catch {
    $resp = $_.Exception.Response
    if ($resp -and [int]$resp.StatusCode -lt 500) { return $true }
    return $false
  }
}

if (-not (Test-Till)) {
  Write-Log "start-till: waiting for $url"
  if ($DryRun) { Write-Output "DRYRUN: $url is not answering; would show the waiting screen"; exit 0 }
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $form = New-Object Windows.Forms.Form
  $form.FormBorderStyle = 'None'; $form.WindowState = 'Maximized'; $form.TopMost = $true
  $form.BackColor = [Drawing.Color]::FromArgb(17, 17, 17); $form.ForeColor = [Drawing.Color]::FromArgb(234, 231, 220)
  $form.ShowInTaskbar = $false
  $label = New-Object Windows.Forms.Label
  $label.Dock = 'Fill'; $label.TextAlign = 'MiddleCenter'
  $label.Font = New-Object Drawing.Font('Segoe UI', 22)
  $form.Controls.Add($label)
  $started = Get-Date
  $timer = New-Object Windows.Forms.Timer
  $timer.Interval = 3000
  $timer.Add_Tick({
    if (Test-Till) { $timer.Stop(); $form.Close(); return }
    $mins = [int]((Get-Date) - $started).TotalMinutes
    $text = "Starting the Alterique till...`n`nWaiting for the internet connection."
    if ($mins -ge 2) {
      $text += "`n`nStill waiting after $mins minutes:`n1. Check the shop router is switched on (lights on).`n2. Switch the router off, wait 30 seconds, switch it on.`n3. Card payments still work on the card machine: write orders on paper meanwhile."
    }
    $label.Text = $text
  })
  $label.Text = "Starting the Alterique till...`n`nWaiting for the internet connection."
  $timer.Start()
  [void]$form.ShowDialog()
}

# 3. Open the till, full screen.
Set-ProfilePreferences $url
$chromeArgs = $ChromeFlags + @($url)
Write-Log "start-till: opening $url in kiosk Chrome"
if ($DryRun) { Write-Output ("DRYRUN: `"$chrome`" " + ($chromeArgs -join ' ')); exit 0 }
Start-Process -FilePath $chrome -ArgumentList $chromeArgs
