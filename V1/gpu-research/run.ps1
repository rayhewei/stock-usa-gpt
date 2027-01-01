$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$python=Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$node=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
if (!(Test-Path -LiteralPath $node)) { $node=(Get-Command node.exe).Source }
$mutex=[Threading.Mutex]::new($false,'Local\StockUsaGPT-V1-G')
try {
  try { $locked=$mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked=$true }
  if (Test-Path -LiteralPath '.\PAUSE') {return}
  if (!$locked) {
    Add-Content gpu.log "$(Get-Date -Format s) Deferred shared GPU busy"
    return
  }
  $env:PYTHONUTF8='1'
  $day=& $node -p "require('../calendar.cjs').latest()"
  if ($LASTEXITCODE) {throw 'Calendar unavailable'}
  if (Test-Path -LiteralPath '.\work\state.json') {
    $prior=& $node -p "require('./work/state.json').day"
    if ($LASTEXITCODE) {throw 'Invalid ledger'}
    if ($day -eq $prior) {return}
  }
  $open=& $node -p "require('../lab/forward.cjs').canIssue('$day')"
  if ($LASTEXITCODE -or $open -ne 'true') {return}
  Add-Content gpu.log "$(Get-Date -Format s) Starting $day"
  & $node prepare.cjs >> gpu.log 2>&1
  if ($LASTEXITCODE) {
    $close=Get-ScheduledTask -TaskName StockUsaGPT-V1-Close -ErrorAction SilentlyContinue
    $refresh=".\work\refresh-$day.txt"
    if ($close.State -eq 'Running' -or ((Test-Path $refresh) -and ((Get-Date)-(Get-Item $refresh).LastWriteTime).TotalMinutes -lt 60)){throw 'Waiting for shared prices'}
    Set-Content $refresh (Get-Date -Format o)
    & $node ..\update.cjs $day >> gpu.log 2>&1
    if ($LASTEXITCODE) {throw 'Price refresh failed'}
    & $node prepare.cjs >> gpu.log 2>&1
    if ($LASTEXITCODE) {throw 'Shared prices incomplete after refresh'}
  }
  & $python -u progress.py gpu >> gpu.log 2>&1
  if ($LASTEXITCODE) {
    if ((Get-Content gpu.log -Tail 1) -match '^GPU busy or hot, retry later\.'){
      Add-Content gpu.log "$(Get-Date -Format s) Deferred GPU busy or hot"
      return
    }
    if (Test-Path PAUSE) {return}
    throw 'GPU run incomplete. Check gpu.log before retrying.'
  }
  & $node check-origin.cjs >> gpu.log 2>&1
  if ($LASTEXITCODE) {throw 'Origin audit failed'}
  & $node publish.cjs >> gpu.log 2>&1
  if ($LASTEXITCODE) {throw 'Paper ledger update failed'}
  Add-Content gpu.log "$(Get-Date -Format s) Finished $day"
} catch {
  Add-Content gpu.log "$(Get-Date -Format s) $_"
  throw
} finally {
  if ($locked) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
