$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
(Get-Command node.exe).Source | Set-Content .\node-path.txt -Encoding ascii
$action=New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -WorkingDirectory $PSScriptRoot -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$PSScriptRoot+'\monitor.ps1"')
$trigger=New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Thursday,Friday,Saturday -At '06:30'
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 5)
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'StockUsaGPT-V1-Close' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description "StockUsaGPT V1 local research alerts for $PSScriptRoot"
