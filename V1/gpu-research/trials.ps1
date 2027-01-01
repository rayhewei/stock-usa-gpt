param([int]$Seed=0)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$node=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
$py=Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$mutex=[Threading.Mutex]::new($false,'Local\StockUsaGPT-V1-G')
try{
 try{$locked=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$locked=$true}
 if(Test-Path PAUSE){return}
 if(!$locked){
  Add-Content trials.log "$(Get-Date -Format s) Deferred shared GPU busy"
  return
 }
 $day=& $node -p "require('../calendar.cjs').latest()"
 if(!$day -or $LASTEXITCODE){throw 'Calendar unavailable'}
 $open=& $node -p "require('../lab/forward.cjs').canIssue('$day')"
 if($LASTEXITCODE){throw 'Trading window unavailable'}
 if($open -ne 'true'){return}
 $prior=$null
 if(Test-Path work/state.json){
  $prior=& $node -p "require('./work/state.json').day"
  if($LASTEXITCODE){throw 'Invalid GPU ledger'}
 }
 if($prior -ne $day){
  Add-Content trials.log "$(Get-Date -Format s) Waiting for GPU close $day"
  return
 }
 if(!$Seed){$Seed=if((Get-Date).TimeOfDay.TotalHours -lt 18.5){102}elseif((Get-Date).Hour -lt 21){203}else{304}}
 $env:V1G_SEED="$Seed"
 $done="work/$day-$Seed.complete"
 if(Test-Path $done){return}
 Add-Content trials.log "$(Get-Date -Format s) Starting $day seed $Seed"
 # Re-screen inputs even on same-close retries. Frozen forecasts stay unchanged.
 & $node prepare.cjs >> trials.log 2>&1
 if($LASTEXITCODE){throw 'Screened GPU input unavailable'}
 for($tryIndex=0;$tryIndex -lt 3;$tryIndex++){
  & $py -u progress.py trials >> trials.log 2>&1
  if(!$LASTEXITCODE){break}
  if(Test-Path PAUSE){return}
  if((Get-Content trials.log -Tail 1) -notmatch '^GPU busy or hot, retry later\.'){throw 'Experiment incomplete'}
  if($tryIndex -ge 2){
   Add-Content trials.log "$(Get-Date -Format s) Deferred GPU busy or hot"
   return
  }
  Add-Content trials.log "$(Get-Date -Format s) Cooling for 90 seconds before rechecking GPU"
  Start-Sleep -Seconds 90
  if(Test-Path PAUSE){return}
 }
 $out=Get-Content work/experiment-path.txt -Raw
 & $py compare.py $out >> trials.log 2>&1
 if($LASTEXITCODE){throw 'Replay mismatch'}
 & $node check-origin.cjs >> trials.log 2>&1
 if($LASTEXITCODE){throw 'Origin audit failed'}
 & $node trials.cjs $out >> trials.log 2>&1
 if($LASTEXITCODE){throw 'Prospective scoring failed'}
 & $py blend.py $out >> trials.log 2>&1
 if($LASTEXITCODE){throw 'Pooling replay failed'}
 & $py ticker_replay.py $out >> trials.log 2>&1
 if($LASTEXITCODE){throw 'Ticker replay failed'}
 & $py range_model.py $out >> trials.log 2>&1
 if($LASTEXITCODE){throw 'Range replay failed'}
 & $node range.cjs $out >> trials.log 2>&1
 if($LASTEXITCODE){throw 'Range comparison failed'}
 Set-Content $done $out
 Add-Content trials.log "$(Get-Date -Format s) Finished $day seed $Seed"
}catch{
 Add-Content trials.log "$(Get-Date -Format s) $_"
 throw
}finally{
 if($locked){$mutex.ReleaseMutex()}
 $mutex.Dispose()
}
