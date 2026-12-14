# auto-sync.ps1: the Stop hook, for PowerShell (Windows PowerShell 5.1 or PowerShell 7).
# Same behaviour as auto-sync.sh:
#   - Never blocks Claude: always exits 0. Problems go to .git/auto-sync.log.
#   - Not a git repo, or no remote: skips quietly (with no remote it still commits locally).
#   - Never commits anything .gitignore excludes, even a file that was tracked before.
#   - Never commits a change that looks like a secret.
#   - Never waits for a password prompt.
#
# Usage: powershell -NoProfile -File scripts/auto-sync.ps1 [-Vault <dir>]

param(
  [string]$Vault = $(if ($env:CLAUDE_PROJECT_DIR) { $env:CLAUDE_PROJECT_DIR } else { (Get-Location).Path })
)

$ErrorActionPreference = 'Continue'
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'Never'

# Drain the hook's JSON input so the pipe closes cleanly.
if ([Console]::IsInputRedirected) { [void][Console]::In.ReadToEnd() }

if (-not (Test-Path -LiteralPath $Vault)) { exit 0 }
Set-Location -LiteralPath $Vault

$script:GitExit = 0
$script:GitErr = ''
# Runs git and returns its stdout. Stderr (warnings such as line-ending notices)
# is kept apart in $script:GitErr, so it never reads as data.
function Invoke-Git {
  $all = & git @args 2>&1
  $script:GitExit = $LASTEXITCODE
  $out = @($all | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { "$_" })
  $script:GitErr = (@($all | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { "$_" }) -join ' ').Trim()
  return ($out -join "`n").Trim()
}

$inside = Invoke-Git rev-parse --is-inside-work-tree
if ($script:GitExit -ne 0 -or $inside -ne 'true') { exit 0 }
# Only sync when the vault is the top of its own repository, never a parent repo.
$prefix = Invoke-Git rev-parse --show-prefix
if ($prefix) { exit 0 }

$gitDir = Invoke-Git rev-parse --absolute-git-dir
$logPath = Join-Path $gitDir 'auto-sync.log'
function Write-SyncLog([string]$Message) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  [System.IO.File]::AppendAllText($logPath, $line + "`n")
}

$config = $null
$configPath = '06_Metadata/config.json'
if (Test-Path -LiteralPath $configPath) {
  try { $config = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json } catch { $config = $null }
}
function Get-SyncFlag([string]$Name, [bool]$Default) {
  if ($config -and $config.autoSync -and ($config.autoSync.PSObject.Properties.Name -contains $Name)) {
    return [bool]$config.autoSync.$Name
  }
  return $Default
}

function Invoke-Sync {
  if (-not (Get-SyncFlag 'commit' $true)) { return }

  # Refuse to touch a repository that is mid-merge, mid-rebase or detached.
  $branch = Invoke-Git symbolic-ref --short -q HEAD
  if ($script:GitExit -ne 0 -or -not $branch) { Write-SyncLog 'detached HEAD; skipped'; return }
  foreach ($state in @('MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD')) {
    if (Test-Path -LiteralPath (Join-Path $gitDir $state)) { Write-SyncLog "$state in progress; skipped"; return }
  }
  $unmerged = Invoke-Git diff --name-only --diff-filter=U
  if ($unmerged) { Write-SyncLog 'unmerged files; skipped'; return }

  # Decide whether this run may push.
  $remote = (Invoke-Git remote) -split "`n" | Select-Object -First 1
  $push = $false
  if ($remote -and (Get-SyncFlag 'push' $true)) {
    if (Get-SyncFlag 'remoteConfirmedPrivate' $false) { $push = $true }
    else { Write-SyncLog "remote '$remote' is not confirmed private (autoSync.remoteConfirmedPrivate in $configPath); committing locally only" }
  }

  # Pull first, fast-forward only. Never merges.
  if ($push) {
    [void](Invoke-Git rev-parse -q --verify '@{u}')
    if ($script:GitExit -eq 0) {
      $pull = Invoke-Git pull --ff-only --quiet
      if ($script:GitExit -ne 0) {
        Write-SyncLog "pull --ff-only failed; committing locally, not pushing. Run 'git pull --rebase' by hand. $($script:GitErr)"
        $push = $false
      }
    }
  }

  # Stage. git add -A already skips untracked files that .gitignore excludes.
  $added = Invoke-Git add -A
  if ($script:GitExit -ne 0) { Write-SyncLog "git add failed: $($script:GitErr)"; return }

  # A file that was tracked before it was added to .gitignore: leave it out.
  $ignoredTracked = Invoke-Git ls-files -ci --exclude-standard
  if ($ignoredTracked) {
    foreach ($file in ($ignoredTracked -split "`n")) { [void](Invoke-Git reset -q -- $file) }
    Write-SyncLog ("left out tracked files that .gitignore excludes (run 'git rm --cached' on them): " + ($ignoredTracked -replace "`n", ' '))
  }

  # Secret guard: if an added line looks like a credential, commit nothing.
  $secretPattern = '(sk-[A-Za-z0-9_-]{20,}|Bearer [A-Za-z0-9._~+/=-]{20,}|[0-9]{8,10}:[A-Za-z0-9_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|xox[abprs]-[A-Za-z0-9-]{10,})'
  $diff = Invoke-Git diff --cached -U0 --no-color
  $addedLines = ($diff -split "`n") | Where-Object { $_.StartsWith('+') }
  if ($addedLines | Where-Object { $_ -cmatch $secretPattern }) {
    [void](Invoke-Git reset -q)
    Write-SyncLog 'a staged change looks like a secret; nothing committed. Move it to .env, then the next turn will sync.'
    Write-Output '{"systemMessage":"auto-sync: a change looks like a secret (API key or token), so nothing was committed. Move it to .env. Details in .git/auto-sync.log."}'
    return
  }

  # Nothing staged: nothing to do.
  [void](Invoke-Git diff --cached --quiet)
  if ($script:GitExit -eq 0) { return }

  $message = 'vault: auto-sync ' + (Get-Date -Format 'yyyy-MM-dd HH:mm')
  $commit = Invoke-Git commit -q -m $message
  if ($script:GitExit -ne 0) { Write-SyncLog "commit failed (is user.name and user.email set?) $($script:GitErr)"; return }

  if (-not $push) { return }

  [void](Invoke-Git rev-parse -q --verify '@{u}')
  if ($script:GitExit -eq 0) { $pushed = Invoke-Git push --quiet }
  else { $pushed = Invoke-Git push --quiet -u $remote $branch }
  if ($script:GitExit -ne 0) { Write-SyncLog "push failed; the commit is safe locally. $($script:GitErr)"; return }
  Write-SyncLog "synced $branch to $remote"
}

# One sync at a time. A lock older than five minutes is stale.
$lock = Join-Path $gitDir 'auto-sync.lock.d'
$haveLock = $false
try { New-Item -ItemType Directory -Path $lock -ErrorAction Stop | Out-Null; $haveLock = $true } catch {
  $age = 0
  try { $age = ((Get-Date) - (Get-Item -LiteralPath $lock).LastWriteTime).TotalSeconds } catch { }
  if ($age -gt 300) {
    Remove-Item -Recurse -Force -LiteralPath $lock -ErrorAction SilentlyContinue
    try { New-Item -ItemType Directory -Path $lock -ErrorAction Stop | Out-Null; $haveLock = $true } catch { Write-SyncLog 'lock busy; skipped' }
  } else {
    Write-SyncLog 'another sync is running; skipped'
  }
}

if ($haveLock) {
  try { Invoke-Sync } finally { Remove-Item -Force -LiteralPath $lock -ErrorAction SilentlyContinue }
}
exit 0
