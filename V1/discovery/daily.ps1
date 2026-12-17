param([switch]$CheckOnly)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$work=Join-Path $PSScriptRoot private
$folders=(Get-Content "$work/runtime.json" -Raw | ConvertFrom-Json).folders
$env:PATH=($folders -join ';')+';'+$env:PATH
$env:GCM_INTERACTIVE='never'
$env:GIT_TERMINAL_PROMPT='0'
$api='https://api.github.com/repos/rayhewei/stock-usa-gpt'
$stamp=Get-Date -Format yyyy-MM-dd
function Write-DiscoveryLog($msg){Add-Content "$work/discovery.log" "$(Get-Date -Format s) $msg"}
try{
 $raw=Invoke-RestMethod "$api/contents/context.json?ref=codex/v1-discovery-state" -MaximumRedirection 0 -TimeoutSec 60
 $context=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($raw.content)) | ConvertFrom-Json
 $topics=@($context.topics | Where-Object {$_ -match '^[A-Za-z0-9 -]{1,70}$'} | Select-Object -Last 40)
 $gaps=@($context.gaps | Where-Object {$_ -match '^[A-Za-z0-9 -]{1,70}$'} | Sort-Object -Unique)
 $stats=foreach($s in $context.engines){
  if($s.engine -in 'A','B','C'){@{engine=$s.engine;pending=[int]$s.pending;n=[int]$s.n;wins=[int]$s.wins;opposite=[int]$s.opposite;shortfall=[int]$s.shortfall}}
 }
 @{topics=$topics;gaps=$gaps;engines=$stats} | ConvertTo-Json -Depth 5 | Set-Content "$work/context.json" -Encoding utf8
 if($CheckOnly){
  node check.cjs seed.json
  if($LASTEXITCODE){throw 'Invalid seed'}
  Write-DiscoveryLog 'Feedback and preflight passed'
  exit 0
 }
 if(Test-Path "$work/$stamp.started"){Write-DiscoveryLog 'Attempt already made';exit 0}
 Set-Content "$work/$stamp.started" 'one discovery cycle'
 & "$PSScriptRoot/design.ps1"
 Set-Location $PSScriptRoot
 $candidate="$work/$stamp.json"
 $id=node check.cjs $candidate
 if($LASTEXITCODE){throw 'Rejected invalid hypothesis'}
 $proposal=Get-Content $candidate -Raw
 if($topics -contains ($proposal | ConvertFrom-Json).topic){Write-DiscoveryLog 'Duplicate topic';exit 0}
 $payload=ConvertTo-Json -InputObject @{ref='main';inputs=@{proposal=$proposal}} -Depth 4 -Compress
 $cred="protocol=https`nhost=github.com`nusername=rayhewei`n`n" | git credential fill
 $token=($cred | Where-Object {$_ -like 'password=*'}) -replace '^password=',''
 if(!$token){throw 'GitHub login missing'}
 Invoke-RestMethod "$api/actions/workflows/v1-discovery.yml/dispatches" -Headers @{Authorization="Bearer $token"} -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($payload)) -ContentType 'application/json' -MaximumRedirection 0 -TimeoutSec 45 | Out-Null
 Write-DiscoveryLog "Submitted $id"
}catch{
 Write-DiscoveryLog "Failed at line $($_.InvocationInfo.ScriptLineNumber)"
 throw
}
