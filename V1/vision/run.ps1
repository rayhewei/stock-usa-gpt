$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$node=(Get-Content ../node-path.txt -Raw).Trim()
if(!(Test-Path -LiteralPath $node)){$node=(Get-Command node.exe).Source}
$python=Join-Path $PSScriptRoot '../gpu-research/.venv/Scripts/python.exe'
$mutex=[Threading.Mutex]::new($false,'Local\StockUsaGPT-V1-G')
$locked=$false
try{
 try{$locked=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$locked=$true}
 if(!$locked -or (Test-Path PAUSE)){return}
 $check=& $node -e "const d=require('../calendar.cjs').latest(),f=require('fs'); console.log(!require('../lab/forward.cjs').canIssue(d)?'closed':require('../summary.json').day!==d?'waiting':f.existsSync('work/report.json')&&require('./work/report.json').day===d?'done':d)"
 if($LASTEXITCODE){throw 'Could not check trading date'}
 if($check -in @('closed','waiting')){return}
 if($check -eq 'done'){
  & $node peers.cjs >> vision.log 2>&1
  if($LASTEXITCODE){throw 'Peer comparison failed'}
  return
 }
 Add-Content vision.log "$(Get-Date -Format s) Starting $check"
 & $node prepare.cjs >> vision.log 2>&1
 if($LASTEXITCODE){throw 'Vision input failed'}
 & $python -u model.py >> vision.log 2>&1
 if($LASTEXITCODE){throw 'Vision training failed'}
 & $node contest.cjs >> vision.log 2>&1
 if($LASTEXITCODE){throw 'Vision contest failed'}
 & $node peers.cjs >> vision.log 2>&1
 if($LASTEXITCODE){throw 'Peer comparison failed'}
 Add-Content vision.log "$(Get-Date -Format s) Finished $check"
}catch{
 Add-Content vision.log "$(Get-Date -Format s) $_"
 throw
}finally{
 if($locked){$mutex.ReleaseMutex()}
 $mutex.Dispose()
}
