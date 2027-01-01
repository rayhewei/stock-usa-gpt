# Local GPU decisions are independent of the cloud dispatch budget.
function Get-StockTrialSlot {
 param([datetime]$Now)
 $seed,$minutes=if($Now.Hour -ge 21){304,1260}elseif($Now.TimeOfDay.TotalMinutes -ge 1110){203,1110}else{102,930}
 [pscustomobject]@{seed=$seed;start=$Now.Date.AddMinutes($minutes)}
}

function Get-StockGpuActivity {
 param([string]$Root,[string]$Kind,[string]$Day,[datetime]$Started,[datetime]$Now)
 $last=$Started
 $source='scheduler'
 $resource=$null
 $tail=@()
 $log=Join-Path $Root "$Kind.log"
 $file=Get-Item -LiteralPath $log -ErrorAction SilentlyContinue
 if($file -and $file.LastWriteTime -ge $Started -and $file.LastWriteTime -le $Now.AddMinutes(1)){
  $last=$file.LastWriteTime
  $source=$file.Name
  $tail=@(Get-Content -LiteralPath $log -Tail 160 -ErrorAction SilentlyContinue)
  # Only the terminal message of this invocation can classify a deferral.
  if($tail[-1] -match 'Deferred shared GPU busy$'){$resource='busy'}
  elseif($tail[-1] -match '^GPU busy or hot, retry later\.|Deferred GPU busy or hot$|Cooling for 90 seconds before rechecking GPU$'){$resource='cooling'}
 }
 $files=@()
 if($Kind -eq 'trials'){
  # A different seed's checkpoint must never keep a stuck trial alive.
  for($j=$tail.Count-1;$j -ge 0;$j--){
   if($tail[$j] -match ' Starting \d{4}-\d\d-\d\d seed '){break}
   if($tail[$j] -match "[\\/]experiments[\\/]($Day-[a-f0-9]{10}) \["){
    $path=Join-Path $Root "work/experiments/$($Matches[1])"
    $files=Get-ChildItem -LiteralPath $path -File -ErrorAction SilentlyContinue | Where-Object {$_.Extension -in '.pt','.npy','.json','.npz'}
    break
   }
  }
 }else{
  $files=Get-ChildItem -LiteralPath (Join-Path $Root 'work') -File -ErrorAction SilentlyContinue |
   Where-Object {$_.Extension -eq '.pt' -or $_.Name -in 'input.json','forecast.json','scores.json','bars.bin','report.json'}
 }
 foreach($file in $files){
  if($file.LastWriteTime -gt $last -and $file.LastWriteTime -le $Now){
   $last=$file.LastWriteTime
   $source=$file.Name
   $resource=$null
  }
 }
 [pscustomobject]@{last=$last;source=$source;resource=$resource}
}

function Get-StockGpuPlan {
 param($Activity,[datetime]$Now,[bool]$Running,[bool]$Occupied,[datetime]$Next,
       [string]$MarkerPrefix,[datetime]$SlotStart)
 $idle=($Now-$Activity.last).TotalMinutes
 $state='review'
 $retryAt=$null
 $resourceAttempt=$null
 if($Running){
  $state=if($idle -gt 45){'stalled'}elseif($Activity.resource){$Activity.resource}else{'running'}
 }elseif($Occupied){
  $state='busy'
 }elseif($Next -gt $Now -and ($Next-$Now).TotalMinutes -le 15){
  $state='scheduled'
  $retryAt=$Next
 }elseif($Activity.resource -and $Activity.last -ge $SlotStart){
  # At most two dispatches for resource conflicts per US close and seed.
  $first="$MarkerPrefix.resource.retry"
  $second="$MarkerPrefix.resource.second.retry"
  $previous=Get-Item -LiteralPath $first -ErrorAction SilentlyContinue
  if(Test-Path -LiteralPath $second){
   $state='deferred'
  }else{
   $resourceAttempt=if($previous){$second}else{$first}
   $last=$Activity.last
   if($previous -and $previous.LastWriteTime -gt $last){$last=$previous.LastWriteTime}
   $retryAt=if($previous){$last.AddMinutes(30)}else{$last.AddMinutes(15)}
   $state=if($Now -ge $retryAt){'reschedule'}else{$Activity.resource}
  }
 }
 [pscustomobject]@{health=$state;retryAt=$retryAt;resourceAttempt=$resourceAttempt}
}
