$ErrorActionPreference='Stop'
$name='StockUsaGPT-V1H-Brains'
$script=Join-Path $PSScriptRoot 'run.ps1'
$old=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if($old -and !$old.Actions.Arguments.Contains($script)){throw 'Task name occupied'}
$shell=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe'
if(!(Test-Path $shell)){$shell=(Get-Process -Id $PID).Path}
$action=New-ScheduledTaskAction -Execute $shell -WorkingDirectory $PSScriptRoot -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$script+'"')
$triggers=foreach($at in @('17:10','19:20','21:00')){
 New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Thursday,Friday,Saturday -At $at
}
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 55)
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Description 'V1-A through O GPT research after forecast freeze, with bounded recovery and no live trading.' -Force

