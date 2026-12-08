# team-kit setup for Windows. Claude Code runs this after installing the plugin:
#   powershell -NoProfile -ExecutionPolicy Bypass -File <team-kit folder>\install.ps1 [-Codex] [-Antigravity] [-DryRun]
# It installs only what is missing or too old: Git 2.41+, Node.js 20+, and the workers you ask for.
# It never logs in for you and never changes Claude Code settings. -DryRun only prints the plan.
# Result: last line [DONE] and exit 0 when ready, [STOP] and exit 1 on a problem, [PLAN] and exit 0 for -DryRun.
# ASCII only on purpose: Windows PowerShell 5.1 misreads UTF-8 files without a BOM.
param(
  [switch]$Codex,
  [switch]$Antigravity,
  [switch]$DryRun
)
$ErrorActionPreference = 'Continue'
$script:problems = 0

function Say([string]$tag, [string]$text) { Write-Output ('[{0}] {1}' -f $tag, $text) }
function Bad([string]$text) { $script:problems++; Say 'FAIL' $text }
function Quote([string]$s) { "'" + $s.Replace("'", "''") + "'" }

# Folders come from Windows itself, not from environment variables.
$WinPS = Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell\v1.0\powershell.exe'
$LocalApp = [Environment]::GetFolderPath('LocalApplicationData')
$RoamingApp = [Environment]::GetFolderPath('ApplicationData')
$HomeDir = [Environment]::GetFolderPath('UserProfile').TrimEnd('\')

# Exact publishers, as Get-AuthenticodeSignature shows them.
$CodexPublisher = 'OpenAI OpCo, LLC'
$AgyPublisher = 'Google LLC'

# New processes will see the saved PATH (Machine, then User). Put it first so this run finds what they will find.
function Update-SessionPath {
  $saved = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';'
  $env:Path = ($saved + ';' + $env:Path)
}

# Looks through PATH itself: drive-qualified entries only, never the current folder or (unless the current folder is
# the home folder or a drive root) anything inside it, and only .exe (plus the .cmd shims npm makes for npm and codex).
function Find-Tool([string]$name) {
  $here = (Get-Location).ProviderPath.TrimEnd('\')
  $guard = ($here -ne $HomeDir -and $here -notmatch '^[A-Za-z]:$')
  $exts = if ($name -eq 'npm' -or $name -eq 'codex') { @('.cmd', '.exe') } else { @('.exe') }
  if ($name -eq 'winget') {
    $alias = Join-Path $LocalApp 'Microsoft\WindowsApps\winget.exe'
    if (Test-Path -LiteralPath $alias) { return $alias }
  }
  foreach ($raw in ([string]$env:Path -split ';')) {
    $dir = $raw.Trim().Trim('"').TrimEnd('\')
    if ($dir -notmatch '^[A-Za-z]:\\') { continue }
    if ($dir -eq $here -or ($guard -and $dir.StartsWith($here + '\', [StringComparison]::OrdinalIgnoreCase))) { continue }
    foreach ($e in $exts) {
      $p = Join-Path $dir ($name + $e)
      if (Test-Path -LiteralPath $p -PathType Leaf) { return $p }
    }
  }
  return $null
}

# Same order as the plugin runner (team.mjs findWorker): override, default per-user install, then PATH.
function Find-Codex {
  if ($env:TEAM_KIT_CODEX) { if (Test-Path -LiteralPath $env:TEAM_KIT_CODEX) { return $env:TEAM_KIT_CODEX } else { return $null } }
  $js = Join-Path $RoamingApp 'npm\node_modules\@openai\codex\bin\codex.js'
  if (Test-Path -LiteralPath $js) { return $js }
  return (Find-Tool 'codex')
}
function Find-Agy {
  if ($env:TEAM_KIT_AGY) { if (Test-Path -LiteralPath $env:TEAM_KIT_AGY) { return $env:TEAM_KIT_AGY } else { return $null } }
  $exe = Join-Path $LocalApp 'agy\bin\agy.exe'
  if (Test-Path -LiteralPath $exe) { return $exe }
  return (Find-Tool 'agy')
}

# The signed native program behind codex.js or the codex shim (the JavaScript launcher itself is not signed).
function Get-CodexBinary([string]$found) {
  if (-not $found) { return $null }
  if ($found -match '\.exe$') { return $found }
  $pkg = if ($found -match '\.js$') { Split-Path (Split-Path $found) } else { Join-Path (Split-Path $found) 'node_modules\@openai\codex' }
  $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  $sub = if ($arch -eq 'ARM64') { 'codex-win32-arm64\vendor\aarch64-pc-windows-msvc\bin\codex.exe' } else { 'codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe' }
  $p = Join-Path $pkg ('node_modules\@openai\' + $sub)
  if (Test-Path -LiteralPath $p -PathType Leaf) { return $p }
  return $null
}

# True only for a valid Authenticode signature whose organisation is exactly $org.
function Test-Publisher([string]$file, [string]$org) {
  if (-not $file -or -not (Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
  $s = Get-AuthenticodeSignature -LiteralPath $file
  if ($s.Status -ne 'Valid' -or -not $s.SignerCertificate) { return $false }
  $e = [regex]::Escape($org)
  return ($s.SignerCertificate.Subject -match ('(^|,\s*)O=("' + $e + '"|' + $e + '(?=,|$))'))
}

function Invoke-Exe([string]$exe, [string[]]$argv) {
  if ($exe -match '\.js$') { & (Find-Tool 'node') $exe @argv } else { & $exe @argv }
}

# True when the program starts and exits 0. A failed start never reuses an older exit code.
function Test-Runs([string]$exe) {
  if (-not $exe) { return $false }
  $global:LASTEXITCODE = 1
  try { Invoke-Exe $exe @('--version') *> $null } catch { return $false }
  return ($LASTEXITCODE -eq 0)
}

# Signature first, then a start test. An unsigned worker is never started by this script.
function Confirm-Worker([string]$label, [string]$exe, [string]$binary, [string]$org) {
  if (-not (Test-Publisher $binary $org)) {
    $what = if ($binary) { "'$binary'" } else { "the program behind '$exe' (not found)" }
    Bad "$label $what has no valid signature from $org. Do not use it: remove it, reinstall from the official source, and tell the person who shared team-kit."
    return
  }
  if (-not (Test-Runs $exe)) { Bad "$label at '$exe' is signed but does not start."; return }
  Say 'OK' "$label ($exe), signed by $org"
}

# [version] major.minor from the tool's own version line; $null when missing, failing or unrecognised.
function Get-ToolVersion([string]$name, [string]$pattern) {
  $exe = Find-Tool $name
  if (-not $exe) { return $null }
  $global:LASTEXITCODE = 1
  try { $out = (& $exe --version 2>$null | Out-String) } catch { return $null }
  if ($LASTEXITCODE -ne 0) { return $null }
  if ($out -match $pattern) { return [version]('{0}.{1}' -f $Matches[1], $Matches[2]) }
  return $null
}

function Invoke-Winget([string]$verb, [string]$id, [string]$label, [string]$url) {
  $winget = Find-Tool 'winget'
  if (-not $winget) {
    if ($DryRun) { Say 'PLAN' "winget is not available: install $label by hand from $url" }
    else { Say 'INFO' "winget is not available, so $label cannot be installed automatically." }
    return
  }
  if ($DryRun) { Say 'PLAN' "winget $verb --id $id --source winget ($label). This accepts the package license and Windows asks for permission."; return }
  Say 'RUN' "winget $verb --id $id ($label). Windows may ask for permission."
  & $winget $verb --id $id -e --source winget --accept-source-agreements --accept-package-agreements --silent --disable-interactivity
  $code = $LASTEXITCODE
  Update-SessionPath
  if ($code -ne 0) { Say 'INFO' ("winget exit code {0} (0x{0:X8}). If the Windows permission prompt was declined, nothing was installed." -f $code) }
}

function Confirm-Requirement([string]$name, [string]$pattern, [version]$min, [string]$id, [string]$label, [string]$url) {
  $v = Get-ToolVersion $name $pattern
  if ($v -and $v -ge $min) { Say 'OK' "$label $v ($(Find-Tool $name))"; return }
  if ($DryRun) { Invoke-Winget ($(if ($v) { 'upgrade' } else { 'install' })) $id $label $url; return }
  $verb = 'install'
  $winget = Find-Tool 'winget'
  if ($v -and $winget) {
    & $winget list --id $id -e --source winget --accept-source-agreements --disable-interactivity *> $null
    if ($LASTEXITCODE -eq 0) { $verb = 'upgrade' }
  }
  Invoke-Winget $verb $id $label $url
  $v = Get-ToolVersion $name $pattern
  if ($v -and $v -ge $min) { Say 'OK' "$label $v ($(Find-Tool $name))" }
  elseif ($v) { Bad "$label $v at $(Find-Tool $name) is older than $min and comes first on PATH. Update or remove that copy, or install $label from $url. Then restart Claude Code and run this again." }
  else { Bad "$label $min or newer is still missing. Install it from $url, restart Claude Code, then run this again." }
}

if ([Environment]::OSVersion.Platform -ne 'Win32NT') { Bad 'team-kit supports Windows only.'; Say 'STOP' '1 problem.'; exit 1 }
if ($DryRun) { Say 'INFO' 'Dry run: nothing will be installed or started except version checks of Git and Node.js.' }

Confirm-Requirement 'git' '(?m)^git version (\d+)\.(\d+)' ([version]'2.41') 'Git.Git' 'Git' 'https://git-scm.com/download/win'
Confirm-Requirement 'node' '(?m)^v(\d+)\.(\d+)' ([version]'20.0') 'OpenJS.NodeJS.LTS' 'Node.js' 'https://nodejs.org'

if ($Codex) {
  $exe = Find-Codex
  if ($exe) {
    if ($DryRun) { Say 'PLAN' "Codex found at '$exe'; its signature will be checked before it is started." }
    else { Confirm-Worker 'Codex' $exe (Get-CodexBinary $exe) $CodexPublisher }
  }
  elseif ($DryRun) { Say 'PLAN' "npm install -g @openai/codex --ignore-scripts (from your npm registry; the program must be signed by $CodexPublisher)" }
  elseif (-not (Find-Tool 'npm')) { Bad 'npm was not found, so Codex cannot be installed. Fix Node.js first.' }
  else {
    $npm = Find-Tool 'npm'
    Say 'RUN' 'npm install -g @openai/codex --ignore-scripts'
    # The package needs no install scripts; skipping them means nothing from the download runs during install.
    & $npm install -g '@openai/codex' --ignore-scripts
    $code = $LASTEXITCODE
    Update-SessionPath
    $exe = Find-Codex
    if ($exe) { Confirm-Worker 'Codex' $exe (Get-CodexBinary $exe) $CodexPublisher }
    elseif ($code -ne 0) { Bad "npm install failed (exit code $code). See the npm output above." }
    else {
      $prefix = (& $npm prefix -g 2>$null | Out-String).Trim()
      Bad "Codex was installed in '$prefix', but team-kit cannot find it there. Set TEAM_KIT_CODEX to '$prefix\node_modules\@openai\codex\bin\codex.js'."
    }
  }
}

$AgyUrl = 'https://antigravity.google/cli/install.ps1'
if ($Antigravity) {
  $exe = Find-Agy
  if ($exe) {
    if ($DryRun) { Say 'PLAN' "Antigravity found at '$exe'; its signature will be checked before it is started." }
    else { Confirm-Worker 'Antigravity' $exe $exe $AgyPublisher }
  }
  elseif ($DryRun) { Say 'PLAN' "Google's official Antigravity installer from $AgyUrl. It installs agy into your user folder, adds it to PATH and your PowerShell profile, and starts agy once to finish setup. The program must be signed by $AgyPublisher." }
  else {
    Say 'RUN' "Google's official Antigravity installer from $AgyUrl"
    # Download first, so a broken or redirected download is never run, then run it in a separate Windows PowerShell.
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('team-kit-agy-' + [guid]::NewGuid().ToString('N') + '.ps1')
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      # The server sends the script as application/octet-stream, so save the bytes as they are. Errors stop here.
      Invoke-WebRequest -UseBasicParsing -Uri $AgyUrl -MaximumRedirection 0 -TimeoutSec 120 -OutFile $tmp -ErrorAction Stop
      $text = [IO.File]::ReadAllText($tmp)
      if ($text.Length -lt 200 -or $text -match '(?i)<html|<!doctype') { throw 'the download does not look like the installer' }
      & $WinPS -NoProfile -ExecutionPolicy Bypass -File $tmp
      if ($LASTEXITCODE -ne 0) { Say 'INFO' "The Antigravity installer exited with code $LASTEXITCODE." }
    } catch {
      Say 'INFO' "Antigravity download or install did not finish: $($_.Exception.Message)"
    } finally {
      Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    }
    Update-SessionPath
    $exe = Find-Agy
    if ($exe) { Confirm-Worker 'Antigravity' $exe $exe $AgyPublisher }
    else { Bad 'Antigravity install failed. You can install it yourself from https://antigravity.google/docs/cli/install' }
  }
}

if ($DryRun) {
  if ($script:problems) { Say 'STOP' "$($script:problems) problem(s) above."; exit 1 }
  Say 'PLAN' 'End of plan. Run again without -DryRun to install.'
  exit 0
}

# Logins need the person at the keyboard. Claude Code's own shell may not see new PATH entries yet, so give full paths.
$exe = Find-Codex
if ($Codex -and $exe -and $script:problems -eq 0) {
  $global:LASTEXITCODE = 1
  Invoke-Exe $exe @('login', 'status') *> $null
  if ($LASTEXITCODE -eq 0) { Say 'OK' 'Codex is logged in.' }
  elseif ($exe -match '\.js$') { Say 'LOGIN' ("Codex needs a login. Run: & {0} {1} login" -f (Quote (Find-Tool 'node')), (Quote $exe)) }
  else { Say 'LOGIN' ("Codex needs a login. Run: & {0} login" -f (Quote $exe)) }
}
$exe = Find-Agy
if ($Antigravity -and $exe -and $script:problems -eq 0) {
  Say 'LOGIN' ("Antigravity: if not signed in yet, open a new PowerShell window, run: & {0}   then sign in." -f (Quote $exe))
}

$runner = Join-Path $PSScriptRoot 'plugins\team-kit\scripts\team.mjs'
$nodeExe = Find-Tool 'node'
if (-not (Test-Path -LiteralPath $runner)) { Bad "The plugin runner was not found at $runner. Reinstall the plugin." }
elseif ($nodeExe -and $script:problems -eq 0) {
  Say 'INFO' 'team-kit doctor:'
  # Node prints UTF-8; decode it as UTF-8 only for this call.
  $saved = [Console]::OutputEncoding
  try {
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    & $nodeExe $runner doctor
    if ($LASTEXITCODE -ne 0) { Bad 'team-kit doctor reported a problem (see the doctor lines above).' }
  } finally { [Console]::OutputEncoding = $saved }
}

if ($script:problems) { Say 'STOP' "$($script:problems) problem(s) above need attention."; exit 1 }
Say 'DONE' 'Setup finished. Fully quit and reopen Claude Code (VS Code: close all windows), then try: /team-kit:team <task>'
exit 0
