$ErrorActionPreference='Stop'
$pw=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe'
if(!(Test-Path $pw)){throw 'PowerShell runtime unavailable'}
$script=Join-Path $PSScriptRoot 'local.ps1'
$name='StockUsaGPT-V1H-Supervisor'
$t=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if($t -and !$t.Actions.Arguments.Contains($script)){throw 'Task name already used'}
$action=New-ScheduledTaskAction -Execute $pw -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$script+'"') -WorkingDirectory $PSScriptRoot
$trigger=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(15) -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'V1-H local health, recovery and research assignments' -Force
