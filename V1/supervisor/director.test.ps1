$ErrorActionPreference='Stop'
. "$PSScriptRoot/recovery.ps1"
$errors=$null
[void][Management.Automation.Language.Parser]::ParseFile("$PSScriptRoot/local.ps1",[ref]$null,[ref]$errors)
if($errors){throw $errors[0]}
$day='2026-12-24'
$now=Get-Date
$root=Join-Path "$PSScriptRoot/private" ([guid]::NewGuid().ToString())
$prefix="$root/$day-organization"
$node=if(Test-Path "$PSScriptRoot/../node-path.txt"){(Get-Content "$PSScriptRoot/../node-path.txt" -Raw).Trim()}
if(!$node -or !(Test-Path -LiteralPath $node)){$node=(Get-Command node).Source}
$source=@{day=$day;hash='a'*64;accepted=0}
$org=@{day=$day;stage='preview';sources=@{A=$source;B=$source;C=@{error='fetch failed'};D=$source;E=$source;F=$source;G=@{day='2026-12-23'};I=$source}}
function Assert-StockCollector {
 param([string]$Expected,[string[]]$Available=@('C'),[bool]$Due=$true,[bool]$Paused=$false,
       [int]$Last=-60,[int]$Next=90,[int]$UntilFallback=120)
 $review=Get-StockOrganizationReview $org $day
 $health=Get-StockOrganizationPlan $review $now $now.AddMinutes($Last) $now.AddMinutes($Next) $now.AddMinutes($UntilFallback) $Due $Paused $prefix $Available
 if($health -ne $Expected){throw "Expected $Expected, got $health"}
}
function Assert-StockDirector {
 param([string]$Expected,[string]$Sync='unavailable',[string]$Cloud='unavailable')
 $result=Invoke-StockDirector $root $node $day $root
 if($result.health -ne $Expected -or $result.receiptSync -ne $Sync -or $result.cloudSync -ne $Cloud){
  throw "Expected $Expected/$Sync/$Cloud, got $($result.health)/$($result.receiptSync)/$($result.cloudSync). $($result.issue)"
 }
}
try{
 New-Item -Path "$root/director/work","$root/board" -ItemType Directory -Force|Out-Null
 $review=Get-StockOrganizationReview $org $day
 if($review.complete -or $review.frozen -or $review.aligned.Count -ne 6 -or $review.missing -join ',' -ne 'C' -or $review.stale -join ',' -ne 'G'){
  throw 'Invalid peer classification'
 }
 Assert-StockCollector preview -Available @('A','B')
 Assert-StockCollector review -Available @('G')
 Assert-StockCollector preview -Due $false
 Assert-StockCollector paused -Paused $true
 Assert-StockCollector preview -Last -29
 Assert-StockCollector scheduled -Next 27
 Set-Content -LiteralPath "$prefix.retry" 'test'
 Assert-StockCollector preview -UntilFallback -1
 (Get-Item -LiteralPath "$prefix.retry").LastWriteTime=$now.AddMinutes(-45)
 Assert-StockCollector preview
 Assert-StockCollector review -UntilFallback -1 -Available @()
 Set-Content -LiteralPath "$prefix.second.retry" 'test'
 Assert-StockCollector deferred -UntilFallback -1
 $org.stage='frozen'
 Assert-StockCollector frozen-partial
 $org.sources.C=$source
 $org.sources.G=$source
 Assert-StockCollector current
 $org.day='2026-12-23'
 Assert-StockCollector waiting -Due $false
 $incidents=@(Get-StockIncidentAssignments @('V1-T partial research evidence','V1-J inputs preview') @() $now)
 if($incidents.Count -ne 2 -or $incidents[0].owner -ne 'T' -or $incidents[1].owner -ne 'P'){throw 'Incident ownership'}
 'Organization alignment, freeze and bounded recovery checks passed'

 Assert-StockDirector missing
 $script=@'
const fs=require('node:fs')
fs.writeFileSync(__dirname+'/work/report.json',JSON.stringify({
 day:'2026-12-24',status:'current',liveEnabled:false,generatedAt:new Date().toISOString()
}))
'@
 $run="$root/director/run.cjs"
 $sync="$root/director/receipt-sync.cjs"
 $cloud="$root/director/cloud.cjs"
 Set-Content -LiteralPath $run -Value $script
 Assert-StockDirector current
 Set-Content -LiteralPath $sync -Value 'process.exitCode=1'
 Assert-StockDirector current
 Set-Content -LiteralPath $sync -Value 'process.exitCode=0'
 Assert-StockDirector current
 (Get-Item -LiteralPath "$root/receipt-sync.status").LastWriteTime=$now.AddMinutes(-31)
 Set-Content -LiteralPath $run -Value $script.Replace('current','partial')
 Assert-StockDirector partial ok
 foreach($bad in $script.Replace('2026-12-24','2026-12-23'),$script.Replace('false','true'),$script.Replace('current','unknown'),$script.Replace('new Date()','new Date(0)'),'process.exitCode=1'){
  Set-Content -LiteralPath $run -Value $bad
  Assert-StockDirector review ok
 }
 Set-Content -LiteralPath $run -Value $script
 Set-Content -LiteralPath $cloud -Value 'process.exitCode=2'
 Assert-StockDirector current ok partial
 Set-Content -LiteralPath $cloud -Value 'process.exitCode=0'
 Assert-StockDirector current ok partial
 (Get-Item -LiteralPath "$root/director-cloud.status").LastWriteTime=$now.AddMinutes(-31)
 Set-Content -LiteralPath $sync -Value 'process.exitCode=1'
 Assert-StockDirector current ok ok
 foreach($folder in 'director','board'){
  Set-Content -LiteralPath "$root/$folder/PAUSE" -Value 'test'
  Assert-StockDirector paused
  Remove-Item -LiteralPath "$root/$folder/PAUSE"
 }
 'Director isolation, report freshness, independent sync cooldowns and pause checks passed'
}finally{
 foreach($file in "$root/director/cloud.cjs","$root/director-cloud.log","$root/director-cloud.status"){
  if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}
 }
 foreach($file in "$prefix.retry","$prefix.second.retry","$root/director/PAUSE","$root/board/PAUSE","$root/director/run.cjs","$root/director/receipt-sync.cjs","$root/director/work/report.json","$root/director.log","$root/receipt-sync.log","$root/receipt-sync.status","$root/director/work","$root/director","$root/board",$root){
  if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}
 }
}
