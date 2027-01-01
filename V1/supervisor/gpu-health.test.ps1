$ErrorActionPreference='Stop'
. "$PSScriptRoot/gpu-health.ps1"
. "$PSScriptRoot/recovery.ps1"
$root=Join-Path $PSScriptRoot ([guid]::NewGuid().ToString())
$day='2026-12-22'
$now=[datetime]'2026-12-23T17:30:00'
$start=$now.AddMinutes(-100)
$slot=Get-StockTrialSlot $now
$prefix="$root/$day-trials-102"
$experiment="$root/work/experiments/$day-012345abcd"
$other="$root/work/experiments/$day-aabbccddee"
function Assert-StockCheck($Pass,$Why){if(!$Pass){throw $Why}}
function Set-StockFixture($Name,$Text,$Age){
 Set-Content -LiteralPath $Name -Value $Text
 (Get-Item -LiteralPath $Name).LastWriteTime=$now.AddMinutes(-$Age)
}
function Get-StockTestPlan([bool]$Running=$false,[bool]$Occupied=$false,[int]$Next=60){
 $activity=Get-StockGpuActivity $root trials $day $start $now
 Get-StockGpuPlan $activity $now $Running $Occupied $now.AddMinutes($Next) $prefix $slot.start
}
try{
 New-Item -ItemType Directory -Path $experiment,$other -Force | Out-Null
 Assert-StockCheck ($slot.seed -eq 102 -and $slot.start.Hour -eq 15 -and $slot.start.Minute -eq 30) 'early trial slot'
 Assert-StockCheck ((Get-StockTrialSlot $now.AddHours(1)).seed -eq 203) 'second trial slot'
 Assert-StockCheck ((Get-StockTrialSlot $now.AddHours(3.5)).seed -eq 304) 'third trial slot'
 Assert-StockCheck ((Get-StockTestPlan $true).health -eq 'stalled') 'silent for 100 minutes'
 Set-StockFixture "$root/trials.log" "$experiment [5395338, 1052073]" 60
 Set-StockFixture "$other/control.pt" 'fixture' 1
 Assert-StockCheck ((Get-StockTestPlan $true).health -eq 'stalled') 'unrelated seed checkpoint'
 Set-StockFixture "$experiment/control.pt" 'fixture' 10
 Assert-StockCheck ((Get-StockTestPlan $true).health -eq 'running') 'fresh matching checkpoint'
 Set-StockFixture "$root/trials.log" 'GPU check 20' 2
 Assert-StockCheck ((Get-StockTestPlan $true).health -eq 'running') 'long inference making progress'
 Set-StockFixture "$root/work/base.pt" 'fixture' 5
 $training=Get-StockGpuActivity $root gpu $day $start $now
 Assert-StockCheck ($training.source -eq 'base.pt') 'training checkpoint'
 Set-StockFixture "$root/trials.log" 'GPU busy or hot, retry later. 82 C' 5
 Assert-StockCheck ((Get-StockTestPlan).health -eq 'cooling') 'thermal cooldown'
 Assert-StockCheck ((Get-StockTestPlan $true).health -eq 'cooling') 'in-process cooldown'
 Set-StockFixture "$root/trials.log" 'Deferred shared GPU busy' 16
 Assert-StockCheck ((Get-StockTestPlan $false $true).health -eq 'busy') 'another GPU job owns device'
 Assert-StockCheck ((Get-StockTestPlan $false $false 10).health -eq 'scheduled') 'upcoming trigger'
 $first=Get-StockTestPlan
 Assert-StockCheck ($first.health -eq 'reschedule' -and $first.resourceAttempt -eq "$prefix.resource.retry") 'resource budget one'
 Set-StockFixture "$prefix.resource.retry" 'fixture' 4
 Assert-StockCheck ((Get-StockTestPlan).health -eq 'busy') 'second retry backoff'
 Set-StockFixture "$prefix.resource.retry" 'fixture' 36
 Set-StockFixture "$root/trials.log" 'Deferred GPU busy or hot' 31
 Assert-StockCheck ((Get-StockTestPlan).resourceAttempt -eq "$prefix.resource.second.retry") 'resource budget two'
 Set-StockFixture "$prefix.resource.second.retry" 'fixture' 1
 Assert-StockCheck ((Get-StockTestPlan).health -eq 'deferred') 'no third reschedule'
 Set-StockFixture "$root/trials.log" @('Deferred GPU busy or hot','Experiment incomplete') 5
 Assert-StockCheck ((Get-StockTestPlan).health -eq 'review') 'training error is independent of contention'
 Set-StockFixture "$root/trials.log" 'Deferred GPU busy or hot' 110
 Assert-StockCheck ((Get-StockTestPlan).health -eq 'review') 'stale log from an earlier run'
 'GPU progress and scheduling checks passed'
}finally{
 foreach($file in "$prefix.resource.retry","$prefix.resource.second.retry","$experiment/control.pt","$other/control.pt","$root/trials.log","$root/work/base.pt",$experiment,$other,"$root/work/experiments","$root/work",$root){
  if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}
 }
}
$report='{"day":"2026-12-22","complete":true,"blocked":false,"issued":18,"total":18}'|ConvertFrom-Json
Assert-StockCheck (Test-StockBrainsCurrent $report $day) 'complete brain snapshot'
foreach($key in 'issued','total'){
 foreach($invalid in 15,17,19,'18',$true,$null){
  $report.$key=$invalid
  Assert-StockCheck (!(Test-StockBrainsCurrent $report $day)) "bad $key"
 }
 $report.$key=18
}
$report.blocked=$true
Assert-StockCheck (!(Test-StockBrainsCurrent $report $day)) 'blocked brain snapshot'
$report.blocked=$false
$report|Add-Member NoteProperty state 'partial'
Assert-StockCheck (!(Test-StockBrainsCurrent $report $day)) 'inconsistent brain state'
$issues=@('StockUsaGPT-V1G-Trials stalled','Scan disagreement','Local quote review ABC')
$first=@(Get-StockIncidentAssignments $issues @() $now)
Assert-StockCheck ($first.Count -eq 2 -and !$first[0].secondary) 'deduplicate an initial incident'
$later=@(Get-StockIncidentAssignments $issues $first $now.AddMinutes(31))
Assert-StockCheck ($later[0].owner -eq 'G' -and $later[0].secondary -eq 'N' -and $later[1].secondary -eq 'K') 'independent secondary assignment'
$cleared=@(Get-StockIncidentAssignments @() $later $now.AddMinutes(45))
Assert-StockCheck ($cleared[0].status -eq 'cleared' -and $later[0].status -eq 'active') 'acknowledge recovery'
$again=@(Get-StockIncidentAssignments $issues $cleared $now.AddHours(1))
Assert-StockCheck ($again[0].secondary -eq 'N' -and $again[0].episodes -eq 2) 'recurring incident'
Assert-StockCheck (@(Get-StockIncidentAssignments @() $again $now.AddDays(8)).Count -eq 0) 'expire resolved history'
'Brain completeness and local incident ownership checks passed'
