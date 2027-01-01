$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
if(!(Test-Path -LiteralPath './work/online-enabled' -PathType Leaf)){exit 0}
$node=(Get-Content -LiteralPath '../node-path.txt' -Raw).Trim()
$log=Join-Path $PSScriptRoot 'work/online-publish.log'
Set-Content -LiteralPath $log -Value ([datetimeoffset]::UtcNow.ToString('o'))
try {
 & $node ./online-refresh.cjs >> $log 2>&1
 if($LASTEXITCODE){Add-Content -LiteralPath $log -Value 'Using last saved report'}
}catch{Add-Content -LiteralPath $log -Value 'Receipt refresh unavailable'}
& $node ./upload.cjs --scheduled >> $log 2>&1
exit $LASTEXITCODE
