$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if(Test-Path PAUSE){return}
$node=(Get-Content ../node-path.txt -Raw).Trim()
if(!(Test-Path $node)){$node=(Get-Command node.exe).Source}
$guard=[Threading.Mutex]::new($false,'Local\StockUsaGPT-V1-Organization')
$held=$false
try{
 try{$held=$guard.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
 if(!$held){return}
 $stage=& $node -e "const day=require('../calendar.cjs').latest(),fs=require('fs');const p=fs.existsSync('work/report.json')?require('./work/report.json'):{};console.log(!require('../lab/forward.cjs').canIssue(day)?'closed':p.day===day&&p.stage==='frozen'?'done':day)"
 if($LASTEXITCODE){throw 'Invalid status'}
 if($stage -eq 'closed'){return}
 if($stage -eq 'done'){
  & $node replay.cjs >> research.log 2>&1
  if($LASTEXITCODE){throw 'Frozen record failed replay'}
  return
 }
 Add-Content research.log "$(Get-Date -Format s) Starting $stage"
 & $node run.cjs >> research.log 2>&1
 if($LASTEXITCODE){throw 'J through N failed'}
 & $node replay.cjs >> research.log 2>&1
 if($LASTEXITCODE){throw 'Frozen record failed replay'}
}finally{
 if($held){$guard.ReleaseMutex()}
 $guard.Dispose()
}
