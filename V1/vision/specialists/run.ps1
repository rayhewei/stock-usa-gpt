param([switch]$PlanOnly)
$ErrorActionPreference='Stop'
$gate=[Threading.Mutex]::new($false,'Local\StockUsaGPT-V1H-Brains')
$held=$false
try{
 try{$held=$gate.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
 if(!$held){return}
 Set-Location -LiteralPath $PSScriptRoot
 foreach($pause in 'PAUSE','../PAUSE','../../brains/PAUSE','../../board/PAUSE'){if(Test-Path -LiteralPath $pause){return}}
 $node=(Get-Content ../../node-path.txt -Raw).Trim()
 if(!(Test-Path -LiteralPath $node)){$node=(Get-Command node.exe).Source}
 if(!(Get-Command codex.exe -ErrorAction SilentlyContinue)){
  $runtime=Get-Content ../../discovery/private/runtime.json -Raw|ConvertFrom-Json
  $env:PATH=($runtime.folders -join ';')+';'+$env:PATH
 }
 $cli=(Get-Command codex.exe).Source
 $python=Join-Path $PSScriptRoot '../../gpu-research/.venv/Scripts/python.exe'
 if(!(Test-Path -LiteralPath $python)){throw 'Missing V1-G Python environment'}
 & $node run.cjs $cli $python $(if($PlanOnly){'plan'}else{'full'})
 if($LASTEXITCODE){throw 'Vision specialist run failed. Check the local specialist report.'}
}finally{
 if($held){$gate.ReleaseMutex()}
 $gate.Dispose()
}
