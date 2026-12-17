param([switch]$CheckOnly,[switch]$SubmitReviewed)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$work=Join-Path $PSScriptRoot 'private'
New-Item -Force -ItemType Directory -Path $work | Out-Null
$cfg=Get-Content "$work/runtime.json" -Raw | ConvertFrom-Json
$env:PATH=($cfg.folders -join ';')+';'+$env:PATH
$env:GCM_INTERACTIVE='never'
$env:GIT_TERMINAL_PROMPT='0'
$api='https://api.github.com/repos/rayhewei/stock-usa-gpt'
$stamp=Get-Date -Format 'yyyy-MM-dd'
function Write-ResearchLog($line){ Add-Content "$work/weekly.log" "$(Get-Date -Format s) $line" }
try{
 $raw=Invoke-RestMethod "$api/contents/feedback.json?ref=codex/v1-b-state" -MaximumRedirection 0 -TimeoutSec 45
 $items=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($raw.content)) | ConvertFrom-Json
 $feedback=foreach($item in $items){
  if($item.family -notmatch '^[a-zA-Z0-9 -]{1,90}$'){throw 'Unexpected family'}
  [ordered]@{family=$item.family;rejected=[bool]$item.error;development=@(foreach($s in $item.development){@{wins=[int]$s.wins;n=[int]$s.n;opposite=[int]$s.opposite;bull=[int]$s.bull;bullWins=[int]$s.bullWins}})}
 }
 ConvertTo-Json -InputObject @($feedback) -Depth 6 | Set-Content "$work/feedback.json" -Encoding utf8
 if(!$CheckOnly -and !$SubmitReviewed){
  if(Test-Path "$work/$stamp.started"){Write-ResearchLog 'Already attempted';exit 0}
  Set-Content "$work/$stamp.started" 'one design allowed'
  try{& "$PSScriptRoot/panel.ps1" literature}catch{Write-ResearchLog 'No paper available. Continuing from development results.'}
  & "$PSScriptRoot/author.ps1" -DraftOnly
 }
 Set-Location $PSScriptRoot
 node compiler.cjs
 if($LASTEXITCODE){throw 'Compiler failed'}
 $id=node preflight.cjs
 if($LASTEXITCODE){throw 'Sandbox rejected proposal'}
 if($CheckOnly){Write-ResearchLog "Preflight OK $id";exit 0}
 if($items.id -contains $id){Write-ResearchLog "Duplicate skipped $id";exit 0}
 if(!$SubmitReviewed){ & "$PSScriptRoot/panel.ps1" review }
 $approval=Get-Content "$work/$stamp-review.json" -Raw | ConvertFrom-Json
 if($approval.approved -ne $true -or (Get-Content "$work/$stamp-reviewed.sha256" -Raw).Trim() -ne (Get-FileHash "$work/draft.json").Hash){throw 'No matching independent review'}
 Set-Location $PSScriptRoot
 $proposal=Get-Content "$work/draft.json" -Raw
 Copy-Item "$work/draft.json" "$work/$stamp-proposal.json"
 $payload=ConvertTo-Json -InputObject @{ref='main';inputs=@{proposal=$proposal}} -Depth 4 -Compress
 $credential="protocol=https`nhost=github.com`nusername=rayhewei`n`n" | git credential fill
 $auth=($credential | Where-Object {$_ -like 'password=*'}) -replace '^password=',''
 if(!$auth){throw 'GitHub login missing'}
 Invoke-RestMethod "$api/actions/workflows/v1-b.yml/dispatches" -Headers @{Authorization="Bearer $auth"} -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($payload)) -ContentType 'application/json' -MaximumRedirection 0 -TimeoutSec 45 | Out-Null
 Write-ResearchLog "Submitted $id"
}catch{
 Write-ResearchLog "Failed at line $($_.InvocationInfo.ScriptLineNumber)"
 throw
}


