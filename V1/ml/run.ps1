$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
if((Test-Path PAUSE) -or (Test-Path ../board/PAUSE)){return}
$node=(Get-Content ../node-path.txt -Raw).Trim()
if(!(Test-Path -LiteralPath $node)){$node=(Get-Command node.exe).Source}
$python=Join-Path $PSScriptRoot '../gpu-research/.venv/Scripts/python.exe'
$mutex=[Threading.Mutex]::new($false,'Local\StockUsaGPT-V1-S')
$held=$false
New-Item -ItemType Directory -Force work | Out-Null
function Invoke-StockMlStage([string]$Runtime,[string[]]$Arguments){
 if((Test-Path PAUSE) -or (Test-Path ../board/PAUSE)){throw 'Paused'}
 Add-Content work/research.log "$(Get-Date -Format s) $Arguments"
 & $Runtime @Arguments >> work/research.log 2>&1
 if($LASTEXITCODE){throw "V1-S failed in $Arguments"}
}
try{
 try{$held=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
 if(!$held){return}
 $state=& $node run.cjs status
 if($LASTEXITCODE){throw 'Invalid V1-S ledger'}
 Invoke-StockMlStage $node @('run.cjs','feedback')
 if($state -eq 'open'){
  # Leave memory for V1-H and the other local trainers. A later start retries.
  $os=Get-CimInstance -ClassName Win32_OperatingSystem
  if($os.FreePhysicalMemory -lt 1572864){
   Add-Content work/research.log "$(Get-Date -Format s) Deferred training with less than 1.5 GiB of available memory"
   return
  }
  Invoke-StockMlStage $node @('prepare.cjs')
  & ./fit.ps1 >> work/research.log 2>&1
  Invoke-StockMlStage $python @('-B','-u','score.py')
 }
 Invoke-StockMlStage $node @('run.cjs','publish')
 Invoke-StockMlStage $node @('run.cjs','audit')
 Add-Content work/research.log "$(Get-Date -Format s) Completed"
}catch{
 Add-Content work/research.log "$(Get-Date -Format s) $($_.Exception.Message)"
 throw
}finally{
 if($held){$mutex.ReleaseMutex()}
 $mutex.Dispose()
}
