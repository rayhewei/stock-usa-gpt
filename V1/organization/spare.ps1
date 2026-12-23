$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if(!(Test-Path work/report.json) -or (Test-Path PAUSE)){return}
$r=Get-Content work/report.json -Raw|ConvertFrom-Json
$job=$r.opportunities.extraGPU
if(!$job -or $r.stage -ne 'frozen'){return}
$node=(Get-Content ../node-path.txt -Raw).Trim()
$day=& $node -p "require('../calendar.cjs').latest()"
if($LASTEXITCODE -or $r.day -ne $day -or (& $node -p "require('../lab/forward.cjs').canIssue('$day')") -ne 'true'){return}
if((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory -lt 6291456){return}
$gpu=(& nvidia-smi --query-gpu=memory.free,temperature.gpu --format=csv,noheader,nounits |Select-Object -First 1) -split ','
if($LASTEXITCODE -or [int]$gpu[0] -lt 4500 -or [int]$gpu[1] -gt 68){return}
if($job.agent -eq 'G'){
 if(Test-Path ../gpu-research/PAUSE){return}
 & ../gpu-research/trials.ps1 -Seed 405
}elseif($job.agent -eq 'I'){
 if(Test-Path ../vision/PAUSE){return}
 $mutex=[Threading.Mutex]::new($false,'Local\StockUsaGPT-V1-G')
 $held=$false
 try{
  try{$held=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
  if(!$held){return}
  & ../gpu-research/.venv/Scripts/python.exe -u spare.py >> research.log 2>&1
  if($LASTEXITCODE){throw 'Spare GPU experiment failed'}
 }finally{
  if($held){$mutex.ReleaseMutex()}
  $mutex.Dispose()
 }
}
