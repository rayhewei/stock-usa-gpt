$ErrorActionPreference='Stop'
$name='StockUsaGPT-V1J-Organization'
$script=Join-Path $PSScriptRoot 'run.ps1'
$old=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if($old -and !$old.Actions.Arguments.Contains($script)){throw 'Task name occupied'}
$shell=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe'
if(!(Test-Path $shell)){$shell=(Get-Process -Id $PID).Path}
$action=New-ScheduledTaskAction -Execute $shell -WorkingDirectory $PSScriptRoot -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$script+'"')
$triggers=foreach($at in @('10:30','14:15','16:15','19:10','20:45')){
 New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Thursday,Friday,Saturday -At $at
}
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 45)
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Description 'V1-J through V1-N paper research, forward validation and agent comparison.' -Force
$name='StockUsaGPT-V1N-Spare'
$script=Join-Path $PSScriptRoot 'spare.ps1'
$old=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if($old -and !$old.Actions.Arguments.Contains($script)){throw 'Task name occupied'}
$action=New-ScheduledTaskAction -Execute $shell -WorkingDirectory $PSScriptRoot -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$script+'"')
$trigger=New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Thursday,Friday,Saturday -At '22:15'
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Conditional spare GPU budget for a research challenger.' -Force
