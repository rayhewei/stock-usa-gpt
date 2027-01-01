$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
. .\recovery.ps1
. .\gpu-health.ps1
$work=Join-Path $PSScriptRoot private
New-Item -ItemType Directory -Force -Path $work | Out-Null
$today=Get-Date -Format yyyy-MM-dd
$now=Get-Date
$issues=@()
$actions=@()
$tasks=@()
$gpuTasks='StockUsaGPT-V1G-GPU','StockUsaGPT-V1G-Trials','StockUsaGPT-V1I-Vision'
$gpuRequested=$false
$brainsActive=$false
try { $actions+=@(& .\repair.ps1) } catch { $issues+="Runtime repair failed. $($_.Exception.Message)" }
$node=(Get-Content ../node-path.txt -Raw).Trim()
$day=& $node -p "require('../calendar.cjs').latest()"
if ($LASTEXITCODE){throw 'Calendar unavailable'}
$canIssue=(& $node -p "require('../lab/forward.cjs').canIssue('$day')") -eq 'true'
$round=[Math]::Floor([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()/14400)
$cloudFile="$work/cloud.json"
$cloud=$null
if(Test-Path $cloudFile){$cloud=Get-Content $cloudFile -Raw|ConvertFrom-Json}
if(!$cloud -or $cloud.round -ne $round -or $cloud.day -ne $day -or ((Get-Date).ToUniversalTime()-([datetimeoffset]$cloud.checked).UtcDateTime).TotalMinutes -gt 15){
 try{
  $uri='https://api.github.com/repos/rayhewei/stock-usa-gpt/contents/state.json?ref=codex/v1-h-state'
  try{
   $response=Invoke-RestMethod $uri -TimeoutSec 15
   $cloud=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($response.content))|ConvertFrom-Json
  }catch{
   $raw='https://raw.githubusercontent.com/rayhewei/stock-usa-gpt/refs/heads/codex/v1-h-state/state.json?v='+[Math]::Floor([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()/900)
   $cloud=Invoke-RestMethod $raw -TimeoutSec 20
  }
  if($cloud.assignments.B -notin 'A','B','C' -or $cloud.assignments.D -notin 'A','B','C'){throw 'Bad assignment'}
  $cloud|ConvertTo-Json -Depth 18|Set-Content $cloudFile
  $cloud.assignments|ConvertTo-Json -Depth 5|Set-Content "$work/assignments.json"
 }catch{$issues+='Cloud sync unavailable. Retaining prior assignment.'}
}
if(!$cloud -or $cloud.day -ne $day -or $cloud.round -lt ($round-1)){$issues+='Cloud snapshot stale'}
if($cloud){$issues+=@($cloud.issues)}
function Read-StockDay($file){
 if(Test-Path $file){return (& $node -p "require('$file').day")}
 return ''
}
$scan=Read-StockDay '../summary.json'
$gpu=Read-StockDay '../gpu-research/work/state.json'
$audit=Read-StockDay './private/audit.json'
$result=$null
$quotes=$null
if($audit -eq $day){$result=Get-Content "$work/audit.json" -Raw|ConvertFrom-Json}
if(Test-Path '../quote-check.json'){
 try{$quotes=Get-Content '../quote-check.json' -Raw|ConvertFrom-Json}catch{$issues+='Unreadable local quote file'}
}
$expected=& $node -p "require('../universe.cjs').universe('$day').requested"
if($LASTEXITCODE -or $expected -notmatch '^\d+$'){throw 'Price-screened coverage unavailable'}
$scanHealth=Get-StockScanHealth $result $quotes $day $expected
$org=$null
if(Test-Path '../organization/work/report.json'){
 try{$org=Get-Content '../organization/work/report.json' -Raw|ConvertFrom-Json}catch{$issues+='Unreadable organization report'}
}
$orgReview=Get-StockOrganizationReview $org $day
if($org.day -eq $day -and !$orgReview.complete){
 $issues+="V1-J inputs $($orgReview.stage) missing [$($orgReview.missing -join ',')] stale [$($orgReview.stale -join ',')]"
}
$nextMarketDay=& $node -p "require('../calendar.cjs').next('$day')"
$fallbackAt=([datetimeoffset]("${nextMarketDay}T11:00:00Z")).LocalDateTime
foreach($job in @(
 @('StockUsaGPT-V1-Close',7,'monitor'),@('StockUsaGPT-V1B-Designer',10,'ai-research'),
 @('StockUsaGPT-V1D-Discovery',11,'discovery'),@('StockUsaGPT-V1G-GPU',15,'gpu'),
 @('StockUsaGPT-V1G-Trials',15.5,'trials'),@('StockUsaGPT-V1I-Vision',7.75,'vision'),
 @('StockUsaGPT-V1J-Organization',10.5,'organization'),@('StockUsaGPT-V1H-Architect',17.5,'architect'),
 @('StockUsaGPT-V1H-Brains',(17+10/60),'brains'),
 @('StockUsaGPT-V1I-Specialists',(18+10/60),'specialists')
)){
 $name,$hour,$kind=$job
 $task=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
 if(!$task){$issues+="Missing $name";continue}
 $i=Get-ScheduledTaskInfo -TaskName $name
 $ran=$i.LastRunTime.ToString('yyyy-MM-dd') -eq $today
 $busy=$task.State -eq 'Running'
 $device=$name -in $gpuTasks
 $paused=$false
 if($device){
  $deviceRoot=if($kind -eq 'vision'){'../vision'}else{'../gpu-research'}
  $paused=Test-Path "$deviceRoot/PAUSE"
 }
 $activity=$plan=$null
 $slotStart=$now.Date
 $due=$now.TimeOfDay.TotalHours -ge ($hour+0.25)
 $key=$kind
 if($kind -eq 'trials'){
  $slot=Get-StockTrialSlot $now
  $slotStart=$slot.start
  $seed=$slot.seed
  $due=$now -ge $slotStart.AddMinutes(15)
  $key="trials-$seed"
 }
 # A Friday slate can remain open across a weekend. Keep the same retry budget until the next US close.
 $retryDay=if($kind -in 'brains','specialists','organization'){$day}else{$today}
 $attempt="$work/$retryDay-$key.retry"
 $marker=$null
 if(Test-Path $attempt){$attempt="$work/$retryDay-$key.second.retry"}
 if($kind -eq 'monitor'){
  $done=($scan -eq $day -and $audit -eq $day -and $scanHealth -eq 'current')
  if($scan -eq $day -and $audit -eq $day -and !$done){
   if($scanHealth -eq 'disagreement'){$attempt=$null}
   elseif($attempt.EndsWith('.second.retry') -and $now.Hour -lt 14){$attempt=$null}
   elseif($scanHealth -eq 'unavailable' -and $now.Hour -lt 10){$attempt=$null}
  }
  $due=$due -and $canIssue
 }elseif($kind -eq 'trials'){
  $done=Test-Path "../gpu-research/work/$day-$seed.complete"
  $due=$due -and [int]$now.DayOfWeek -ge 2 -and $canIssue -and $gpu -eq $day -and !$paused
 }elseif($kind -eq 'architect'){
  $done=Test-Path "$work/architecture/$day.json"
  $due=$due -and $canIssue -and !(Test-Path PAUSE-ARCHITECT) -and !(Test-Path ../board/PAUSE) -and (Read-StockDay '../board/work/report.json') -eq $day
  $attempt=$null
 }elseif($kind -eq 'organization'){
  $done=$orgReview.frozen
  $paused=Test-Path '../organization/PAUSE'
  $due=($due -or $now -ge $fallbackAt) -and $canIssue -and $scan -eq $day
  if(!$busy){
   $available=@('A','B','C','D','E','F' | Where-Object {$cloud.day -eq $day -and $cloud.agents.$_.day -eq $day})
   if($gpu -eq $day){$available+='G'}
   if(($tasks | Where-Object {$_.name -eq 'StockUsaGPT-V1I-Vision'}).health -eq 'current'){$available+='I'}
   $nextRun=if($i.NextRunTime){$i.NextRunTime}else{[datetime]::MinValue}
   $orgHealth=Get-StockOrganizationPlan $orgReview $now $i.LastRunTime $nextRun $fallbackAt $due $paused "$work/$retryDay-$key" $available
   $plan=[pscustomobject]@{health=$orgHealth}
  }
  if($org.missing){$issues+="Independent validation missing outcomes $($org.missing)"}
 }elseif($kind -eq 'brains'){
  $brainsActive=$busy -or ($task.State -ne 'Disabled' -and $i.NextRunTime -gt $now -and ($i.NextRunTime-$now).TotalMinutes -le 15)
  $brains=$null
  if(Test-Path '../brains/work/report.json'){
   try{$brains=Get-Content '../brains/work/report.json' -Raw|ConvertFrom-Json}catch{$issues+='Unreadable brains report'}
  }
  $current=$brains -is [pscustomobject] -and $brains.day -is [string] -and $brains.day -eq $day
  $blocked=$current -and $brains.blocked -is [bool] -and $brains.blocked
  $done=Test-StockBrainsCurrent $brains $day
  if($current -and $brains.requests.overdue -gt 0){$issues+="Board has $($brains.requests.overdue) overdue research questions"}
  if($current -and $brains.quality.unexplainedRejected -gt 0){$issues+="Price and vote reconciliation pending for $($brains.quality.unexplainedRejected) inputs"}
  if($current -and $brains.quality -and !$brains.quality.pricePanelVerified){$issues+='Price panel verification incomplete'}
  $paused=(Test-Path '../brains/PAUSE') -or (Test-Path '../board/PAUSE')
  $beijing=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId($now,'China Standard Time')
  $slateDate=[datetime]::ParseExact($day,'yyyy-MM-dd',[Globalization.CultureInfo]::InvariantCulture).AddDays(1)
  $due=$canIssue -and $beijing -ge $slateDate.AddHours($hour).AddMinutes(15) -and !$paused
  if($due -and !$done -and !$blocked){
   # Match the runner's frozen inputs before spending a recovery attempt.
   $board=$null
   if(Test-Path '../board/work/report.json'){
    try{$board=Get-Content '../board/work/report.json' -Raw|ConvertFrom-Json}catch{$issues+='Unreadable local board'}
   }
   $due=$org.day -eq $day -and $org.stage -eq 'frozen' -and $board.day -eq $day -and $board.stage -eq 'frozen' -and $board.scope -eq 'local' -and $board.source -eq $org.policy
   $untilNext=if($i.NextRunTime){($i.NextRunTime-$now).TotalMinutes}else{0}
   if(($untilNext -gt 0 -and $untilNext -le 30) -or ($attempt.EndsWith('.second.retry') -and $beijing -lt $slateDate.AddHours(20))){$attempt=$null}
  }
  if($paused -or $blocked){$attempt=$null}
 }elseif($kind -eq 'specialists'){
  # The six CPU reviewers use the frozen vision round and share Codex capacity with the parent team.
  $done=$false
  if(!$busy){
   $nextRun=if($i.NextRunTime){$i.NextRunTime}else{[datetime]::MinValue}
   $plan=Get-StockSpecialistPlan (Split-Path $PSScriptRoot) $day $now $canIssue $nextRun $brainsActive ($attempt.EndsWith('.second.retry'))
   if($plan.health -eq 'review' -and ($now-$i.LastRunTime).TotalMinutes -le 30){$plan.health='scheduled'}
   $done=$plan.health -eq 'current'
   if($plan.issue){$issues+="$name $($plan.issue)"}
  }
 }elseif($kind -eq 'vision'){
  $done=(Read-StockDay '../vision/work/report.json') -eq $day
  $due=$due -and $canIssue -and $scan -eq $day -and !$paused
 }elseif($kind -eq 'gpu'){
  $done=$gpu -eq $day
  $due=$due -and $canIssue -and $scan -eq $day -and !$paused
 }else{
  $log=if($kind -eq 'discovery'){'discovery.log'}else{'weekly.log'}
  $line=Get-Content "../$kind/private/$log" -Tail 30 -ErrorAction SilentlyContinue |
    Where-Object {$_ -notmatch 'Feedback and preflight passed|Attempt already made'} | Select-Object -Last 1
  $done=$ran -and $i.LastTaskResult -eq 0 -and $line -match "^$today.*(Submitted|Duplicate)"
  if(Test-Path "../$kind/private/$today.started"){
   if(Test-StockResearchRetry $kind "../$kind/private" $today $line){
    $marker="../$kind/private/$today.started"
   }else{$attempt=$null}
  }
 }
 if($device -and ($busy -or ($due -and !$done))){
  $activity=Get-StockGpuActivity $deviceRoot $kind $day $i.LastRunTime $now
  if(!$busy -and $i.LastRunTime -lt $slotStart){$activity.resource=$null}
  $occupied=$gpuRequested
  if(!$busy -and !$occupied){
   foreach($peer in $gpuTasks){
    if($peer -ne $name -and (Get-ScheduledTask -TaskName $peer -ErrorAction SilentlyContinue).State -eq 'Running'){$occupied=$true;break}
   }
  }
  $nextRun=if($i.NextRunTime){$i.NextRunTime}else{[datetime]::MinValue}
  $plan=Get-StockGpuPlan $activity $now $busy $occupied $nextRun "$work/$day-$key" $slotStart
  if($plan.health -eq 'reschedule'){$attempt=$plan.resourceAttempt}
 }
 if($done -and $i.LastTaskResult -ne 0 -and !$busy){$issues+="$name output current but last return code $($i.LastTaskResult)"}
 $health=if($task.State -eq 'Disabled'){'disabled'}elseif($plan){$plan.health}elseif($busy){
  $lastProgress=$i.LastRunTime
  if($kind -eq 'monitor' -and (Test-Path ../monitor.log)){
   $written=(Get-Item ../monitor.log).LastWriteTime
   if($written -gt $lastProgress){$lastProgress=$written}
  }
  if(($now-$lastProgress).TotalMinutes -gt 45){'stalled'}else{'running'}
 }elseif($done){'current'}elseif($paused){'paused'}elseif($kind -eq 'brains' -and $blocked){'blocked'}elseif(!$due){'waiting'}else{'review'}
 $retry=($health -eq 'review' -and ($now-$i.LastRunTime).TotalMinutes -gt 30) -or $health -eq 'reschedule'
 if($retry -and $attempt -and !(Test-Path $attempt)){
  try{
   if($marker){
    $backup="$marker.$($now.Ticks).timeout"
    Move-Item -LiteralPath $marker -Destination $backup
   }
   # Reserve bounded recoveries before dispatch so a failed start cannot cause a retry storm.
   $reserve=$health -eq 'reschedule' -or $kind -in 'specialists','organization'
   if($reserve){Set-Content $attempt $now.ToString('o')}
   Start-ScheduledTask -TaskName $name
   if($kind -eq 'brains'){$brainsActive=$true}
   if($device){$gpuRequested=$true}
   if(!$reserve){Set-Content $attempt $now.ToString('o')}
   $actions+=if($health -eq 'reschedule'){"Rescheduled $name after GPU contention"}else{"Retried $name"}
   $health='retry requested'
  }catch{
   if($marker -and $backup -and !(Test-Path $marker)){Move-Item -LiteralPath $backup -Destination $marker}
   $issues+="Failed to retry $name"
  }
 }
 if($health -in 'review','disabled','stalled','blocked'){$issues+="$name $health"}
 if($health -eq 'deferred'){$issues+="$name retry budget exhausted"}
 $entry=[ordered]@{name=$name;health=$health;last=$i.LastRunTime.ToString('s');code=$i.LastTaskResult;next=$i.NextRunTime.ToString('s')}
 if($activity){
  $entry.lastProgress=$activity.last.ToString('o')
  $entry.progressSource=$activity.source
  $entry.resource=$activity.resource
  if($plan.retryAt){$entry.retryAt=$plan.retryAt.ToString('o')}
 }
 if($kind -eq 'trials'){$entry.scheduledSeed=$seed}
 if($kind -eq 'specialists' -and $plan){$entry.issued=$plan.issued;$entry.total=6}
 $tasks+=[pscustomobject]$entry
}
$mlReview=$null
if(Test-Path ../ml/run.ps1){
 try{
  $mlName='StockUsaGPT-V1S-ML'
  $mlTask=Get-ScheduledTask -TaskName $mlName -ErrorAction SilentlyContinue
  $mlLast=if($mlTask){Get-ScheduledTaskInfo -TaskName $mlName}
  $mlPaused=(Test-Path ../ml/PAUSE) -or (Test-Path ../board/PAUSE)
  $mlState=if(Test-Path ../ml/work/report.json){Get-Content ../ml/work/report.json -Raw | ConvertFrom-Json}
  $mlCurrent=$mlState -and $mlState.day -eq $day -and $mlState.stage -eq 'frozen' -and $mlState.liveEnabled -eq $false
  $mlHealth=if(!$mlTask){'missing'}elseif($mlTask.State -eq 'Disabled'){'disabled'}elseif($mlPaused){'paused'}elseif($mlTask.State -eq 'Running'){'running'}elseif($mlCurrent){'current'}else{'waiting'}
  if($mlHealth -eq 'waiting' -and $scan -eq $day -and $canIssue -and $mlLast.LastRunTime.Year -gt 2000 -and $now.TimeOfDay.TotalHours -ge 9.5 -and ($now-$mlLast.LastRunTime).TotalMinutes -ge 30){
   $mlMarker="$work/$day-ml.retry"
   if(Test-Path $mlMarker){$mlMarker="$work/$day-ml.second.retry"}
   if(!(Test-Path $mlMarker)){
    Set-Content $mlMarker $now.ToString('o')
    Start-ScheduledTask -TaskName $mlName
    $actions+='Retried V1-S paper research'
    $mlHealth='retry requested'
   }else{$mlHealth='review'}
  }
  if($mlHealth -in 'missing','disabled','review'){$issues+="V1-S $mlHealth"}
  if($mlState.missing){$issues+="V1-S missing paper outcomes $($mlState.missing)"}
  if($mlHealth -eq 'current' -and $mlLast.LastTaskResult -and $mlLast.LastRunTime.Date -eq $now.Date){$issues+='V1-S audit needs review'}
  $mlReview=[ordered]@{day=$mlState.day;health=$mlHealth;calls=$mlState.predictions;completed=$mlState.completed;eligible=$mlState.eligible;missing=$mlState.missing}
  $tasks+=[pscustomobject]@{name=$mlName;health=$mlHealth;last=$mlLast.LastRunTime;code=$mlLast.LastTaskResult;next=$mlLast.NextRunTime}
 }catch{$issues+="V1-S supervision error. $($_.Exception.Message)"}
}
$failureReview=$null
if($scan -eq $day -and (Test-Path ../learning/run.cjs) -and !(Test-Path ../learning/PAUSE) -and !(Test-Path ../board/PAUSE)){
 try{
  & $node ../learning/cloud.cjs >> "$work/learning.log" 2>&1
  if($LASTEXITCODE){throw 'Waiting for cloud evidence'}
 }catch{$issues+='GitHub failure review sync deferred. Local review continues.'}
 try{
  & $node ../learning/run.cjs >> "$work/learning.log" 2>&1
  if($LASTEXITCODE){throw 'Review process failed'}
  $learning=Get-Content ../learning/work/report.json -Raw|ConvertFrom-Json
  if($learning.day -ne $day -or $learning.liveEnabled -ne $false){throw 'Invalid research report'}
  $failureReview=[ordered]@{day=$learning.day;cases=$learning.cases;pending=$learning.paper.pending;eligible=$learning.paper.eligible;open=$learning.tasks.Count;answered=$learning.answered}
  $auditKey="$day $($learning.chain) $($learning.policy)"
  $proof="$work/learning-audit.txt"
  if($learning.chain -ne 'root' -and (!(Test-Path $proof) -or (Get-Content $proof -Raw).Trim() -ne $auditKey)){
   & $node ../learning/audit.cjs >> "$work/learning.log" 2>&1
   if($LASTEXITCODE){$issues+='V1-K review required for missing or revised paper evidence'}
   else{Set-Content $proof $auditKey}
  }
  foreach($task in $learning.tasks){
   if($task.overdue){$issues+="V1-$($task.owner) overdue failure investigation from $($task.issued)"}
  }
  if($learning.paper.missing){$issues+="V1-K missing paper outcomes $($learning.paper.missing)"}
  if($learning.originals.missing){$issues+="V1-L missing original outcomes $($learning.originals.missing)"}
 }catch{$issues+="Failure review will retry next cycle. See private/learning.log. $($_.Exception.Message)"}
}
if($audit -eq $day){
 & $node ./evidence.cjs
 if($LASTEXITCODE){$issues+='Local forward evidence report unavailable'}
 if($scanHealth -ne 'current'){$issues+="Scan $scanHealth ($($result.coverage -join '/') sampled, $expected requested)"}
 if($result.priceIssues.Count){$issues+="Local quote review $($result.priceIssues -join ', ')"}
}
$gpuScores=if(Test-Path '../gpu-research/work/state.json'){
 & $node -p "JSON.stringify(require('../gpu-research/work/state.json').ledger.stats.map(({id,category,n,wins,origins,missing,status})=>({id,category,n,wins,origins,missing,status})))" | ConvertFrom-Json
}
$tickerScores=$null
if(Test-Path '../gpu-research/work/prospective'){
 try{
  $tickerScores=& $node ../gpu-research/ticker.cjs | ConvertFrom-Json
  if($LASTEXITCODE -or !$tickerScores){throw 'No valid ticker evidence'}
  foreach($r in $tickerScores){
   if($r.missing){$issues+="GPU ticker evidence $($r.category) missing $($r.missing)"}
  }
 }catch{$issues+="GPU ticker evidence unavailable. $($_.Exception.Message)"}
}
$directorReview=Invoke-StockDirector (Split-Path $PSScriptRoot) $node $day $work
if($directorReview.issue){$issues+=$directorReview.issue}
$report=@{tickerScores=$tickerScores;scanHealth=$scanHealth;coverage=$result.coverage;gpuScores=$gpuScores;checked=$now.ToString('o');day=$day;scan=$scan;gpu=$gpu;tasks=$tasks;issues=$issues;actions=$actions;assignments=$cloud.assignments}
$previous=@()
if(Test-Path "$work/local.json"){
 try{$previous=(Get-Content "$work/local.json" -Raw|ConvertFrom-Json).incidentAssignments}catch{$issues+='Previous local incident record unreadable'}
}
$report.incidentAssignments=@(Get-StockIncidentAssignments $issues $previous $now)
if($brains -and $brains.day -eq $day){
 $report.research=[pscustomobject]@{issued=$brains.issued;expected=$brains.total;nextPriority=$brains.priority;workload=$brains.allocation;questions=$brains.requests;rejections=$brains.quality.rejected;explained=$brains.quality.explainedRejected;comparisons=$brains.sourceComparisons}
}
$report.issues=$issues
$report.failureReview=$failureReview
$report.mlReview=$mlReview
$report.organizationReview=$orgReview
$report.directorReview=$directorReview
$report|ConvertTo-Json -Depth 8|Set-Content "$work/local.tmp"
Move-Item -LiteralPath "$work/local.tmp" -Destination "$work/local.json" -Force
$report|ConvertTo-Json -Depth 8 -Compress|Add-Content "$work/history-$($now.ToString('yyyy-MM')).jsonl"
$tasks|Format-Table name,health,code
$issues
if((Test-Path ../board/run.cjs) -and !(Test-Path ../board/PAUSE)){
 & $node ../board/run.cjs >> "$work/board.log" 2>&1
 if($LASTEXITCODE){throw 'V1-O failed. See private/board.log. The next supervisor cycle will retry.'}
}
