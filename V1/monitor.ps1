param([switch]$Offline,[switch]$Quiet)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
function Show-StockNotice($message) {
  if (!$Quiet) {
    $shell=New-Object -ComObject WScript.Shell
    [void]$shell.Popup($message,180,'StockUsaGPT V1',64)
  }
}
try {
  $nodePath=(Get-Content .\node-path.txt -Raw).Trim()
  if (!(Test-Path -LiteralPath $nodePath)) {$nodePath=(Get-Command node.exe).Source}
  $day=& $nodePath -p "require('./calendar.cjs').latest()"
  if ($LASTEXITCODE -ne 0) { throw 'Calendar failed' }
  if (!$Offline) {
    & $nodePath .\update.cjs $day >> .\monitor.log 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'Refresh failed' }
  }
  & $nodePath .\scan.cjs >> .\monitor.log 2>&1
  if ($LASTEXITCODE -ne 0) { throw 'Scan failed' }
  foreach ($script in @('audit.cjs','verify.cjs','report.cjs','supervisor/gate.cjs')) {
    & $nodePath $script >> .\monitor.log 2>&1
    if ($LASTEXITCODE -ne 0) {throw "Failed $script"}
  }
  $result=Get-Content .\summary.json -Raw | ConvertFrom-Json
  if ($result.day -ne $day) {throw 'Unexpected close date'}
  $audit=Get-Content .\supervisor\private\audit.json -Raw | ConvertFrom-Json
  if($audit.day -ne $day){throw 'Stale audit'}
  $lines = foreach($a in $audit.approved){
    if($a.category -eq 'D'){
      "$($a.symbol) D at or above $($a.bullAbove) or at or below $($a.bearBelow) by $($a.through) | historical first move bullish $($a.bullFirstPct)% / bearish $($a.bearFirstPct)% / both $($a.bothSameDayPct)% / neither $($a.neitherPct)% | move hits $($a.wins)/$($a.n)"
      continue
    }
    if($a.category -eq 'C15'){
      $target=if($a.direction -eq 'bull'){"at or above $($a.bullAbove)"}else{"at or below $($a.bearBelow)"}
      "$($a.symbol) C $($a.direction) $target by $($a.through) | $($a.method) $($a.wins)/$($a.n)"
      continue
    }
    if($a.category -eq 'C'){
      "$($a.symbol) X above $($a.bullAbove) or below $($a.bearBelow) by $($a.through) | $($a.direction) hint | move hits $($a.wins)/$($a.n)"
      continue
    }
    "$($a.symbol) $($a.category) $($a.direction) beyond $($a.threshold) by $($a.through) | $($a.method) $($a.wins)/$($a.n)"
  }
  $lines=@($lines | Where-Object {$_})
  $receipt=".\history\$day-$($result.requested).sent"
  if ($lines.Count -gt 0 -and !$Quiet -and !(Test-Path $receipt)){
    $msg="Research signals at $day close. Small samples can mislead. Stock targets only.$([Environment]::NewLine)"+($lines -join [Environment]::NewLine)
    Add-Content .\alerts.log $msg
    Show-StockNotice ($msg.Substring(0,[Math]::Min(760,$msg.Length))+"`nAll $($lines.Count) signals in V1\alerts.csv")
    Set-Content $receipt $msg
  }
  Add-Content .\monitor.log "$(Get-Date -Format s) OK $day scanned=$($result.scanned)/$($result.requested) alerts=$(@($result.alerts).Count)"
} catch {
  $failure="$(Get-Date -Format s) Monitoring failed. $($_.Exception.Message) See V1\monitor.log"
  Add-Content .\monitor.log $failure
  Show-StockNotice $failure
  exit 1
}
