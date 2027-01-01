function Test-StockResearchRetry {
 param([string]$Kind,[string]$Folder,[string]$Today,[string]$LastLine)
 if($Kind -notin 'ai-research','discovery' -or $LastLine -notmatch "^$Today.*Failed at line"){return $false}
 $source=if($Kind -eq 'ai-research'){'author.log'}else{'designer.log'}
 $path=Join-Path $Folder $source
 $marker=Join-Path $Folder "$Today.started"
 if(!(Test-Path $path) -or !(Test-Path $marker)){return $false}
 $start=Get-Item $marker
 if((Get-Item $path).LastWriteTime -lt $start.LastWriteTime){return $false}
 if($Kind -eq 'ai-research' -and (Test-Path "$Folder/$Today-proposal.json")){return $false}
 if($Kind -eq 'discovery' -and (Test-Path "$Folder/$Today.json") -and (Get-Item "$Folder/$Today.json").Length -gt 0){return $false}
 $end=Get-Content $path -Tail 4
 $reset=$end | Where-Object {$_ -match '^ERROR: .*usage limit.*try again at [0-9]{1,2}:[0-9]{2} [AP]M\.?$'} | Select-Object -Last 1
 if($reset -and $reset -match 'try again at (\d{1,2}:\d{2} [AP]M)\.?$'){
  $time=[datetime]::ParseExact($Matches[1],'h:mm tt',[Globalization.CultureInfo]::InvariantCulture)
  $retryAt=$start.LastWriteTime.Date.Add($time.TimeOfDay)
  if($retryAt -lt $start.LastWriteTime){$retryAt=$retryAt.AddDays(1)}
  return (Get-Date) -ge $retryAt.AddMinutes(2)
 }
 return [bool]($end -match '^ERROR: (workspace routing discovery timed out|.*connection timed out|.*stream disconnected before completion)')
}


function Get-StockScanHealth {
 param($Audit,$Quotes,[string]$Day,[int]$Expected)
 if(!$Audit -or $Audit.day -ne $Day -or $Audit.coverage.Count -ne 2 -or $Expected -lt 1 -or
   $Audit.coverage[1] -ne $Expected -or $Audit.coverage[0] -gt $Expected -or $Audit.coverage[0]*10 -lt $Expected*9){return 'coverage'}
 if(!$Quotes -or $Quotes.day -ne $Day){return 'unavailable'}
 foreach($q in $Quotes.checks){if($q.status -eq 'review'){return 'disagreement'}}
 foreach($r in $Audit.reasons){
  if(!($Quotes.checks | Where-Object { $_.symbol -eq $r.symbol -and $_.day -eq $Day -and $_.status -eq 'matched' })){return 'unavailable'}
 }
 if($Audit.priceIssues.Count){return 'unavailable'}
 return 'current'
}

function Test-StockBrainsCurrent {
 param($Report,[string]$Day)
 # Early 15-role snapshots can truthfully say complete for the previous roster.
 return $Report -is [pscustomobject] -and $Report.day -is [string] -and $Report.day -eq $Day -and
   $Report.complete -is [bool] -and $Report.complete -and $Report.blocked -is [bool] -and !$Report.blocked -and
   ($Report.total -is [long] -or $Report.total -is [int]) -and $Report.total -eq 18 -and
   ($Report.issued -is [long] -or $Report.issued -is [int]) -and $Report.issued -eq 18 -and
   (!$Report.PSObject.Properties['state'] -or $Report.state -eq 'complete')
}

function Get-StockOrganizationReview {
 param($Report,[string]$Day)
 # A hash of an empty vote list is valid. Only its date and integrity matter here.
 $peers='A','B','C','D','E','F','G','I'
 $aligned=@()
 $stale=@()
 $missing=@()
 foreach($id in $peers){
  $s=$Report.sources.$id
  if($s.stale -or ($s.day -and $s.day -ne $Day)){$stale+=$id}
  elseif($s.error -or $s.day -ne $Day -or $s.hash -notmatch '^[a-f0-9]{64}$'){$missing+=$id}
  else{$aligned+=$id}
 }
 $stage=if(!$Report){'missing'}elseif($Report.day -ne $Day){'stale'}else{$Report.stage}
 $frozen=$stage -eq 'frozen'
 [pscustomobject]@{
  day=$Report.day;stage=$stage;aligned=$aligned;expected=$peers.Count;stale=$stale;missing=$missing
  frozen=$frozen;complete=($aligned.Count -eq $peers.Count -and $Report.day -eq $Day)
 }
}

function Get-StockOrganizationPlan {
 param($Review,[datetime]$Now,[datetime]$Last,[datetime]$Next,[datetime]$FallbackAt,
       [bool]$Due,[bool]$Paused,[string]$Prefix,[string[]]$Available)
 # Only request the existing J paper collector. The cloud and GPU supervisors
 # retain ownership of their producers. A partial freeze can never be reopened.
 if($Review.frozen){
  if($Review.complete){return 'current'}
  return 'frozen-partial'
 }
 if($Paused){return 'paused'}
 $state=if($Review.stage -eq 'preview'){'preview'}else{'waiting'}
 if(!$Due){return $state}
 if($Next -gt $Now -and ($Next-$Now).TotalMinutes -le 30){return 'scheduled'}
 if(($Now-$Last).TotalMinutes -le 30){return $state}
 $first="$Prefix.retry"
 if(Test-Path -LiteralPath $first){
  if(Test-Path -LiteralPath "$Prefix.second.retry"){return 'deferred'}
  if(($Now-(Get-Item -LiteralPath $first).LastWriteTime).TotalMinutes -le 30){return $state}
  # Reserve one chance for J's next-session 11:00 UTC fallback, even over holidays.
  if($Now -lt $FallbackAt){return $state}
 }
 if($Now -lt $FallbackAt -and $Review.stage -in 'preview','waiting'){
  $ready=@(($Review.missing + $Review.stale) | Where-Object {$_ -in $Available})
  if(!$ready.Count){return $state}
 }
 return 'review'
}

function Invoke-StockDirector {
 param([string]$Root,[string]$Node,[string]$Day,[string]$Work)
 # Inline in V1-H. No independent scheduled task or dependency on a frozen J slate.
 $result=[pscustomobject]@{day=$Day;health='missing';generatedAt=$null;receiptSync='unavailable';cloudSync='unavailable';issue=$null}
 if((Test-Path -LiteralPath "$Root/director/PAUSE") -or (Test-Path -LiteralPath "$Root/board/PAUSE")){
  $result.health='paused'
  return $result
 }
 if(!(Test-Path -LiteralPath "$Root/director/run.cjs")){
  $result.issue='V1-T research director runner missing'
  return $result
 }
 # Independent 30-minute cooldowns for read-only cloud evidence and receipts.
 # A failed read cannot stop research, overwrite a prior close or trigger delivery.
 if(Test-Path -LiteralPath "$Root/director/cloud.cjs"){
  try{
   $marker="$Work/director-cloud.status"
   if(!(Test-Path -LiteralPath $marker) -or ((Get-Date)-(Get-Item -LiteralPath $marker).LastWriteTime).TotalMinutes -ge 30){
    Set-Content -LiteralPath $marker -Value 'unavailable'
    & $Node "$Root/director/cloud.cjs" > "$Work/director-cloud.log" 2>&1
    if(!$LASTEXITCODE){Set-Content -LiteralPath $marker -Value 'ok'}
    elseif($LASTEXITCODE -eq 2){Set-Content -LiteralPath $marker -Value 'partial'}
   }
   $status=(Get-Content -LiteralPath $marker -Raw).Trim()
   if($status -in 'ok','partial'){$result.cloudSync=$status}
  }catch{$result.cloudSync='unavailable'}
 }
 if(Test-Path -LiteralPath "$Root/director/receipt-sync.cjs"){
  try{
   $marker="$Work/receipt-sync.status"
   if(!(Test-Path -LiteralPath $marker) -or ((Get-Date)-(Get-Item -LiteralPath $marker).LastWriteTime).TotalMinutes -ge 30){
    Set-Content -LiteralPath $marker -Value 'unavailable'
    & $Node "$Root/director/receipt-sync.cjs" > "$Work/receipt-sync.log" 2>&1
    if(!$LASTEXITCODE){Set-Content -LiteralPath $marker -Value 'ok'}
   }
   if((Get-Content -LiteralPath $marker -Raw).Trim() -eq 'ok'){$result.receiptSync='ok'}
  }catch{$result.receiptSync='unavailable'}
 }
 try{
  $started=[datetimeoffset]::UtcNow
  & $Node "$Root/director/run.cjs" > "$Work/director.log" 2>&1
  if($LASTEXITCODE){throw 'Runner failed'}
  $r=Get-Content -LiteralPath "$Root/director/work/report.json" -Raw | ConvertFrom-Json
  if($r.day -ne $Day -or $r.liveEnabled -isnot [bool] -or $r.liveEnabled -or $r.status -notin 'current','partial' -or
     !$r.generatedAt -or [datetimeoffset]$r.generatedAt -lt $started.AddSeconds(-1) -or
     [datetimeoffset]$r.generatedAt -gt [datetimeoffset]::UtcNow){throw 'Stale or invalid report'}
  $result.generatedAt=$r.generatedAt
  $result.health=$r.status
  if($r.status -eq 'partial'){$result.issue='V1-T partial research evidence. Check director/work/report.json.'}
 }catch{
  $result.health='review'
  $result.issue='V1-T review failed. Check private/director.log. V1-H will retry next cycle.'
 }
 return $result
}

function Test-StockSpecialistsCurrent {
 param($Report,[string]$Day)
 return $Report -is [pscustomobject] -and $Report.day -is [string] -and $Report.day -eq $Day -and
   $Report.complete -is [bool] -and $Report.complete -and $Report.blocked -is [bool] -and !$Report.blocked -and
   $Report.liveEnabled -is [bool] -and !$Report.liveEnabled -and
   ($Report.total -is [long] -or $Report.total -is [int]) -and $Report.total -eq 6 -and
   ($Report.issued -is [long] -or $Report.issued -is [int]) -and $Report.issued -eq 6
}

function Test-StockVisionFrozen {
 param($Report,$Scores,[string]$Day,[datetime]$Now)
 # The local contest uses recorded and round to identify an issued result.
 if($Report.day -isnot [string] -or $Report.day -ne $Day -or $Scores.day -isnot [string] -or $Scores.day -ne $Day -or
    !$Report.recorded -or ($Report.stage -and $Report.stage -ne 'frozen') -or ($Report.scope -and $Report.scope -ne 'local') -or
    ($Report.round -isnot [int] -and $Report.round -isnot [long]) -or
    ($Scores.round -isnot [int] -and $Scores.round -isnot [long]) -or $Scores.round -ne $Report.round -or
    $Scores.scores -isnot [pscustomobject] -or $Report.scanned -lt 1 -or $Scores.scores.PSObject.Properties.Name.Count -ne $Report.scanned){return $false}
 try{
  $recorded=[datetimeoffset]$Report.recorded
  $ny=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId($recorded,'Eastern Standard Time')
  $close=[datetime]::ParseExact($Day,'yyyy-MM-dd',[Globalization.CultureInfo]::InvariantCulture).AddHours(16)
  return $recorded -le [datetimeoffset]$Now -and $ny.DateTime -ge $close
 }catch{return $false}
}

function Get-StockSpecialistPlan {
 param([string]$Root,[string]$Day,[datetime]$Now,[bool]$CanIssue,[datetime]$Next,
       [bool]$ParentBusy,[bool]$Second)
 $file=Join-Path $Root 'vision/specialists/work/report.json'
 $report=$null
 $errorText=$null
 if(Test-Path -LiteralPath $file){
  try{$report=Get-Content -LiteralPath $file -Raw | ConvertFrom-Json -ErrorAction Stop}
  catch{$errorText='unreadable specialist report'}
 }
 $today=$report -is [pscustomobject] -and $report.day -is [string] -and $report.day -eq $Day
 $result=[pscustomobject]@{health='waiting';issue=$errorText;issued=if($today){$report.issued}else{0}}
 if($today -and (($report.blocked -is [bool] -and $report.blocked) -or ($report.liveEnabled -is [bool] -and $report.liveEnabled))){
  $result.health='blocked'
  return $result
 }
 if(Test-StockSpecialistsCurrent $report $Day){$result.health='current';return $result}
 foreach($folder in 'vision','vision/specialists','brains','board'){
  if(Test-Path -LiteralPath (Join-Path $Root "$folder/PAUSE")){$result.health='paused';return $result}
 }
 $beijing=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId($Now,'China Standard Time')
 $slateDate=[datetime]::ParseExact($Day,'yyyy-MM-dd',[Globalization.CultureInfo]::InvariantCulture).AddDays(1)
 if(!$CanIssue -or $beijing -lt $slateDate.AddHours(18).AddMinutes(25)){return $result}
 if($ParentBusy){$result.health='busy';return $result}
 if(($Next -gt $Now -and ($Next-$Now).TotalMinutes -le 30) -or ($Second -and $beijing -lt $slateDate.AddHours(20).AddMinutes(30))){
  $result.health='scheduled'
  return $result
 }
 try{
  $vision=Get-Content -LiteralPath (Join-Path $Root 'vision/work/report.json') -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
  $scores=Get-Content -LiteralPath (Join-Path $Root 'vision/work/scores.json') -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
  if(Test-StockVisionFrozen $vision $scores $Day $Now){$result.health='review';return $result}
 }catch{}
 $result.issue='waiting for matching frozen vision report and scores'
 return $result
}

function Get-StockIncidentAssignments {
 param([string[]]$Issues,$Prior,[datetime]$Now)
 # Recurrence is counted by distinct incidents, never the number of health checks.
 $history=@{}
 foreach($row in $Prior){
  if(!$row.key -or !$row.lastSeen){continue}
  try{$seen=[datetime]$row.lastSeen}catch{continue}
  if($seen -ge $Now.AddDays(-7) -and $seen -le $Now){$history[$row.key]=$row}
 }
 $active=@{}
 foreach($issue in $Issues){
  if(!$issue){continue}
  $key,$owner,$support,$remedy=switch -Regex ($issue){
   '^V1-T' {'director','T','K','Inspect the director report and its source evidence before the next research cycle';break}
   '^V1-J inputs' {'peer-inputs','P','J','Reconcile peer dates and missing snapshots without reopening any frozen forecast';break}
   'V1I-Specialists' {'vision-specialists','I','H','Check the frozen vision round and restore missing specialist results before the deadline';break}
   'V1G-Trials' {'gpu-trials','G','N','Check the seed, thermal guard and checkpoint before adjusting the experiment budget';break}
   'V1G-GPU|GPU' {'gpu','G','I','Check device occupancy and sequence work with vision';break}
   'V1I-Vision' {'vision','I','G','Check device availability and the last chart checkpoint';break}
   'V1B-Designer' {'design','B','D','Check saved proposals and verify retry eligibility';break}
   'V1D-Discovery' {'discovery','D','B','Check proposed research for duplicate submissions';break}
   'V1J-Organization|Independent validation' {'validation','J','K','Reconcile the frozen slate and missing outcomes';break}
   'V1H-Brains' {'brains','H','O','Check role completion and the frozen local board';break}
   'V1H-Architect' {'architecture','H','Q','Review unresolved workload and design requests';break}
   'price|quote|coverage|scan|V1-Close' {'market-data','P','K','Check source disagreement and validate coverage independently';break}
   'cloud|sync|board' {'sync','O','P','Check snapshot freshness and source consistency';break}
   default {'operations','H','L','Identify the failure and verify recovery evidence'}
  }
  if($active[$key]){$active[$key].issues+=$issue;continue}
  $priorRow=$history[$key]
  $episodes=if($priorRow){[int]$priorRow.episodes}else{0}
  if($priorRow.status -eq 'active'){$opened=[datetime]$priorRow.opened}else{$opened=$Now;$episodes++}
  $recurring=$episodes -ge 2 -or ($Now-$opened).TotalMinutes -ge 30
  $active[$key]=[pscustomobject]@{
   key=$key;owner=$owner;secondary=if($recurring){$support}else{$null};action=$remedy
   status='active';episodes=$episodes;opened=$opened.ToString('o');lastSeen=$Now.ToString('o');issues=@($issue)
  }
 }
 foreach($key in $history.Keys){
  if(!$active[$key]){
   $item=$history[$key].PSObject.Copy()
   $item.status='cleared'
   $active[$key]=$item
  }
 }
 $active.Values | Sort-Object key
}
