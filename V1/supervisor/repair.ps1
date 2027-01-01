$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$runtime=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies'
$pw=Join-Path $runtime 'native\powershell\pwsh.exe'
$node=Join-Path $runtime 'node\bin\node.exe'
$git=Join-Path $runtime 'native\git\cmd\git.exe'
$cli=(Get-Command codex.exe -ErrorAction SilentlyContinue).Source
if(!$cli -or !(Test-Path -LiteralPath $cli)){
 $package=& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "(Get-AppxPackage OpenAI.Codex | Select-Object -First 1).InstallLocation"
 $cli=Join-Path $package 'app\resources\codex.exe'
}
foreach($p in @($pw,$cli,$node,$git)){if(!(Test-Path -LiteralPath $p)){throw "Missing dependency $p"}}
$paths=@{folders=@((Split-Path $cli),(Split-Path $node),(Split-Path $git))}|ConvertTo-Json
foreach($dir in 'ai-research','discovery'){
 $file=Join-Path $root "$dir\private\runtime.json"
 if((Get-Content $file -Raw).Trim() -ne $paths.Trim()){[IO.File]::WriteAllText($file,$paths)}
}
[IO.File]::WriteAllText((Join-Path $root 'node-path.txt'),$node)
foreach($name in 'StockUsaGPT-V1B-Designer','StockUsaGPT-V1D-Discovery','StockUsaGPT-V1G-GPU','StockUsaGPT-V1G-Trials','StockUsaGPT-V1I-Vision','StockUsaGPT-V1I-Specialists','StockUsaGPT-V1J-Organization','StockUsaGPT-V1N-Spare','StockUsaGPT-V1H-Architect','StockUsaGPT-V1H-Brains'){
 $t=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
 if(!$t -or $t.State -eq 'Running'){continue}
 $a=$t.Actions[0]
 if(!(Test-Path -LiteralPath $a.Execute) -and $a.Arguments.Contains($root)){
  $action=New-ScheduledTaskAction -Execute $pw -Argument $a.Arguments -WorkingDirectory $a.WorkingDirectory
  Set-ScheduledTask -TaskName $name -Action $action | Out-Null
  Write-Output "Repaired $name"
 }
}
