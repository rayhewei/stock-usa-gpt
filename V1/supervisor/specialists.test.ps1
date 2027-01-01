$ErrorActionPreference='Stop'
. "$PSScriptRoot/recovery.ps1"
$day='2026-12-22'
$now=([datetimeoffset]'2026-12-23T19:00:00+08:00').LocalDateTime
$root=Join-Path $PSScriptRoot ([guid]::NewGuid().ToString())
$visionFile=Join-Path $root 'vision/work/report.json'
$scoresFile=Join-Path $root 'vision/work/scores.json'
$resultFile=Join-Path $root 'vision/specialists/work/report.json'
$inputText='{"day":"2026-12-22","round":1,"recorded":"2026-12-23T03:59:00.096Z","scanned":1}'
$scoresText='{"day":"2026-12-22","round":1,"scores":{"ABC":[2,0.1]}}'
$valid='{"day":"2026-12-22","total":6,"issued":6,"complete":true,"blocked":false,"liveEnabled":false}'
function Assert-StockSpecialistHealth {
 param([string]$Expected,[bool]$Open=$true,[bool]$ParentBusy=$false,[bool]$Second=$false,
       [datetime]$When=$now,[datetime]$Next=[datetime]::MinValue)
 $plan=Get-StockSpecialistPlan $root $day $When $Open $Next $ParentBusy $Second
 if($plan.health -ne $Expected){throw "Expected $Expected, got $($plan.health), $($plan.issue)"}
}
try{
 foreach($folder in 'vision/work','vision/specialists/work','brains','board'){
  New-Item -Path "$root/$folder" -ItemType Directory -Force|Out-Null
 }
 Assert-StockSpecialistHealth waiting
 Set-Content -LiteralPath $visionFile $inputText
 Set-Content -LiteralPath $scoresFile $scoresText
 Assert-StockSpecialistHealth review
 Assert-StockSpecialistHealth waiting -Open $false
 Assert-StockSpecialistHealth waiting -When $now.AddMinutes(-36)
 Assert-StockSpecialistHealth busy -ParentBusy $true
 Assert-StockSpecialistHealth scheduled -Next $now.AddMinutes(15)
 Assert-StockSpecialistHealth scheduled -Second $true
 Assert-StockSpecialistHealth review -Second $true -When $now.AddMinutes(91)
 foreach($folder in 'vision','vision/specialists','brains','board'){
  Set-Content -LiteralPath "$root/$folder/PAUSE" 'fixture'
  Assert-StockSpecialistHealth paused
  Remove-Item -LiteralPath "$root/$folder/PAUSE"
 }
 foreach($bad in '{',$scoresText.Replace('2026-12-22','2026-12-21'),$scoresText.Replace('"round":1','"round":2')){
  Set-Content -LiteralPath $scoresFile $bad
  Assert-StockSpecialistHealth waiting
 }
 Set-Content -LiteralPath $scoresFile $scoresText
 foreach($bad in '{',$inputText.Replace('2026-12-22','2026-12-21'),$inputText.Replace('03:59','13:59'),$inputText.Replace('2026-12-23','2026-12-22'),$inputText.Replace('"scanned":1','"scanned":2')){
  Set-Content -LiteralPath $visionFile $bad
  Assert-StockSpecialistHealth waiting
 }
 Set-Content -LiteralPath $visionFile $inputText
 foreach($bad in '{',$valid.Replace('2026-12-22','2026-12-21'),$valid.Replace('true','false'),
                $valid.Replace('":6','":18'),$valid.Replace('"issued":6','"issued":5'),$valid.Replace('":6','":"6"')){
  Set-Content -LiteralPath $resultFile $bad
  Assert-StockSpecialistHealth review
 }
 foreach($key in 'blocked','liveEnabled'){
  Set-Content -LiteralPath $resultFile $valid.Replace($key+'":false',$key+'":true')
  Assert-StockSpecialistHealth blocked
 }
 Set-Content -LiteralPath $resultFile $valid
 Assert-StockSpecialistHealth current
 if(Test-StockBrainsCurrent ($valid|ConvertFrom-Json) $day){throw 'Specialists were counted as the parent roster'}
 $issues=@('StockUsaGPT-V1I-Specialists blocked')
 $first=@(Get-StockIncidentAssignments $issues @() $now)
 $again=@(Get-StockIncidentAssignments $issues $first $now.AddMinutes(31))
 if($again[0].owner -ne 'I' -or $again[0].secondary -ne 'H'){throw 'Specialist ownership'}
 'Specialist freeze, roster, scheduling, pause and incident checks passed'
}finally{
 foreach($file in $resultFile,$visionFile,$scoresFile){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}}
 foreach($folder in 'vision/specialists/work','vision/specialists','vision/work','vision','brains','board'){
  $dir=Join-Path $root $folder
  if(Test-Path -LiteralPath "$dir/PAUSE"){Remove-Item -LiteralPath "$dir/PAUSE"}
  if(Test-Path -LiteralPath $dir){Remove-Item -LiteralPath $dir}
 }
 if(Test-Path -LiteralPath $root){Remove-Item -LiteralPath $root}
}
