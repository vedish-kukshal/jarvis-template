# session-start.ps1: the SessionStart hook, for PowerShell. Same behaviour as session-start.sh.
# Says whether today's daily note exists and how many open loops there are,
# plus two nudges: family call and inbox. Prints one JSON object and exits 0.
#
# Usage: powershell -NoProfile -File scripts/session-start.ps1 [-Vault <dir>]

param(
  [string]$Vault = $(if ($env:CLAUDE_PROJECT_DIR) { $env:CLAUDE_PROJECT_DIR } else { (Get-Location).Path })
)

$ErrorActionPreference = 'Continue'
if ([Console]::IsInputRedirected) { [void][Console]::In.ReadToEnd() }
if (-not (Test-Path -LiteralPath $Vault)) { exit 0 }
Set-Location -LiteralPath $Vault

$config = $null
if (Test-Path -LiteralPath '06_Metadata/config.json') {
  try { $config = Get-Content -Raw -LiteralPath '06_Metadata/config.json' | ConvertFrom-Json } catch { $config = $null }
}
$name = 'Jarvis'
if ($config -and $config.assistantName) { $name = $config.assistantName }

$today = $null
if ($config -and $config.timezone) {
  try {
    $today = [System.TimeZoneInfo]::ConvertTime((Get-Date), [System.TimeZoneInfo]::FindSystemTimeZoneById($config.timezone)).ToString('yyyy-MM-dd')
  } catch {
    # Windows PowerShell 5.1 knows only Windows zone names; Node knows names like Europe/Lisbon.
    try {
      $d = & node -e 'try { process.stdout.write(new Intl.DateTimeFormat(''en-CA'', { timeZone: process.argv[1] }).format(new Date())) } catch (e) {}' $config.timezone 2>$null
      if ("$d" -match '^\d{4}-\d{2}-\d{2}$') { $today = "$d" }
    } catch { }
  }
}
if (-not $today) { $today = (Get-Date).ToString('yyyy-MM-dd') }

$dn = 'Daily Notes'
$notes = @()
if (Test-Path -LiteralPath $dn) {
  $notes = @(Get-ChildItem -LiteralPath $dn -File | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}\.md$' } | Sort-Object Name)
}
$latest = $null
if ($notes.Count -gt 0) { $latest = $notes[-1].BaseName }

if (Test-Path -LiteralPath (Join-Path $dn "$today.md")) {
  $note = "Today's daily note exists ($dn/$today.md)."
  $noteShort = "today's note: written"
} elseif ($latest) {
  $note = "Today's daily note does not exist yet. The latest is $dn/$latest.md."
  $noteShort = "today's note: not yet (latest $latest)"
} else {
  $note = 'There are no daily notes yet.'
  $noteShort = 'no daily notes yet'
}

$open = 0
if (Test-Path -LiteralPath 'TODO.md') {
  $open = @(Get-Content -LiteralPath 'TODO.md' -Encoding UTF8 | Where-Object { $_ -match '^\s*- \[ \]' }).Count
}
if ($open -eq 1) { $loops = '1 open loop in TODO.md.' } else { $loops = "$open open loops in TODO.md." }

$extra = ''
$every = 0
if ($config -and $config.familyCallEveryDays) { $every = [int]$config.familyCallEveryDays }
if ($every -gt 0) {
  $famDates = @()
  if (Test-Path -LiteralPath $dn) {
    $famDates = @(Get-ChildItem -LiteralPath $dn -File -Filter '*.md' |
      Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}' -and (Select-String -LiteralPath $_.FullName -SimpleMatch '#family-call' -Quiet) } |
      ForEach-Object { $_.Name.Substring(0, 10) } | Sort-Object)
  }
  if ($famDates.Count -gt 0) {
    $last = $famDates[-1]
    $ago = [int][Math]::Round(([datetime]::ParseExact($today, 'yyyy-MM-dd', $null) - [datetime]::ParseExact($last, 'yyyy-MM-dd', $null)).TotalDays)
    if ($ago -ge $every) { $extra += " Family call due: the last one logged was $last, $ago days ago (cadence: every $every days)." }
  } else {
    $extra += ' No family call logged yet (tag #family-call in a daily note).'
  }
}

if (Test-Path -LiteralPath '00_Inbox') {
  $inbox = @(Get-ChildItem -LiteralPath '00_Inbox' -Force | Where-Object { -not $_.Name.StartsWith('.') }).Count
  if ($inbox -gt 0) { $extra += " $inbox $(if ($inbox -eq 1) { 'item' } else { 'items' }) in 00_Inbox." }
}

if ((Test-Path -LiteralPath 'CLAUDE.md') -and (Select-String -LiteralPath 'CLAUDE.md' -SimpleMatch '{{' -Quiet)) {
  $extra += ' CLAUDE.md still has {{placeholders}}: the owner has not been onboarded. Offer /onboard first.'
}

$summary = "$name - $today - $noteShort - open loops: $open"
$context = "Session start, $today. $note $loops$extra Read CLAUDE.md, 00_Index.md, 06_Metadata/schema.md, the latest daily note and TODO.md before acting."

$out = [ordered]@{
  systemMessage      = $summary
  hookSpecificOutput = [ordered]@{
    hookEventName     = 'SessionStart'
    additionalContext = $context
  }
}
Write-Output ($out | ConvertTo-Json -Compress -Depth 4)
exit 0
