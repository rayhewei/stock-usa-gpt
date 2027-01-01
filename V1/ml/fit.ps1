$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$python=Join-Path $PSScriptRoot '../gpu-research/.venv/Scripts/python.exe'
if(!(Test-Path "$PSScriptRoot/vendor/xgboost/__init__.py")){throw 'Install V1-S requirements into vendor'}
$env:PYTHONUTF8='1'
$env:OPENBLAS_NUM_THREADS='1'
$env:MKL_NUM_THREADS='1'
$env:OMP_NUM_THREADS='3'
function Invoke-StockMlPython([string[]]$Arguments) {
 if(Test-Path PAUSE){throw 'Paused'}
 & $python -B -u @Arguments
 if($LASTEXITCODE){throw "V1-S failed in $Arguments"}
}
Invoke-StockMlPython -Arguments @('dataset.py')
$prior=$env:PYTHONPATH
try{
 $env:PYTHONPATH=Join-Path $PSScriptRoot 'vendor'
 Invoke-StockMlPython -Arguments @('train.py','trees')
}finally{$env:PYTHONPATH=$prior}
$mutex=[Threading.Mutex]::new($false,'Local\StockUsaGPT-V1-G')
$held=$false
try{
 try{$held=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
 $env:V1_S_CUDA=if($held){'1'}else{'0'}
 Invoke-StockMlPython -Arguments @('train.py','temporal')
}finally{
 $env:V1_S_CUDA='0'
 if($held){$mutex.ReleaseMutex()}
 $mutex.Dispose()
}
