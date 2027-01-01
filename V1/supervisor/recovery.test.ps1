$ErrorActionPreference='Stop'
. "$PSScriptRoot/recovery.ps1"
$tmp=Join-Path "$PSScriptRoot/private" ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $tmp | Out-Null
$today='2026-12-22'
try {
 Set-Content "$tmp/$today.started" 'test'
 Set-Content "$tmp/author.log" 'ERROR: workspace routing discovery timed out'
 if(!(Test-StockResearchRetry ai-research $tmp $today "$today Failed at line 28")){throw 'timeout not retried'}
 if(Test-StockResearchRetry ai-research $tmp $today "$today Submitted x"){throw 'duplicate'}
 Set-Content "$tmp/$today-proposal.json" '{}'
 if(Test-StockResearchRetry ai-research $tmp $today "$today Failed at line 28"){throw 'ambiguous submission'}
 Set-Content "$tmp/designer.log" 'Rejected invalid hypothesis'
 if(Test-StockResearchRetry discovery $tmp $today "$today Failed at line 16"){throw 'review bypass'}
 Set-Content "$tmp/designer.log" 'ERROR: workspace routing discovery timed out'
 if(!(Test-StockResearchRetry discovery $tmp $today "$today Failed at line 16")){throw 'D timeout'}
 'Five recovery checks passed'
}finally{
 foreach($name in "$today.started","$today-proposal.json",'author.log','designer.log'){Remove-Item -LiteralPath (Join-Path $tmp $name) -ErrorAction SilentlyContinue}
 Remove-Item -LiteralPath $tmp
}


$report=@{day=$today;coverage=@(496,562);reasons=@(@{symbol='TEST'});priceIssues=@()}
$q=@{day=$today;checks=@(@{symbol='TEST';day=$today;status='matched'})}
if((Get-StockScanHealth $report $q $today 562) -ne 'coverage'){throw 'short scan'}
$report.coverage=@(548,562)
if((Get-StockScanHealth $report $q $today 562) -ne 'current'){throw 'complete scan'}
if((Get-StockScanHealth $report $q $today 563) -ne 'coverage'){throw 'expanded list'}
$q.checks[0].status='review'
if((Get-StockScanHealth $report $q $today 562) -ne 'disagreement'){throw 'disagreement'}
$q.checks[0].status='unavailable'
if((Get-StockScanHealth $report $q $today 562) -ne 'unavailable'){throw 'unavailable'}
$q.checks=@()
if((Get-StockScanHealth $report $q $today 562) -ne 'unavailable'){throw 'missing check'}
'Six coverage and quote checks passed'
