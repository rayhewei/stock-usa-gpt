$ErrorActionPreference='Stop'
$mutex = [Threading.Mutex]::new($false,'Local\StockUsaGPT-V1H-Brains')
$held=$false
try {
 try {$held=$mutex.WaitOne(0)} catch [System.Threading.AbandonedMutexException] {$held=$true}
 if(!$held){return}
 Set-Location $PSScriptRoot
 if((Test-Path PAUSE) -or (Test-Path ../board/PAUSE)){return}
 $node=(Get-Content ../node-path.txt -Raw).Trim()
 if(!(Get-Command codex.exe -ErrorAction SilentlyContinue)){
  $runtime=Get-Content ../discovery/private/runtime.json -Raw|ConvertFrom-Json
  $env:PATH=($runtime.folders -join ';')+';'+$env:PATH
 }
 $cli=(Get-Command codex.exe).Source
 & $node run.cjs $cli
 if($LASTEXITCODE){throw 'Local research stopped. Inspect the V1/brains work directory.'}
} finally {
 if($held){$mutex.ReleaseMutex()}
 $mutex.Dispose()
}
