$ErrorActionPreference='Stop'
$name='StockUsaGPT-V1G-GPU'
$script=Join-Path $PSScriptRoot 'run.ps1'
$previous=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if ($previous -and !$previous.Actions.Arguments.Contains($script)) { throw 'Task name occupied' }
$shell=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe'
if (!(Test-Path -LiteralPath $shell)) { $shell=(Get-Process -Id $PID).Path }
$action=New-ScheduledTaskAction -Execute $shell -WorkingDirectory $PSScriptRoot -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$script+'"')
$triggers=foreach ($at in @('14:45','17:45','20:45')) {
  New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Thursday,Friday,Saturday -At $at
}
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 60)
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Description 'Local GPU paper research. Reads shared prices and waits for idle GPU on AC power.' -Force
