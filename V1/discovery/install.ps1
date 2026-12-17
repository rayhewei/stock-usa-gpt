$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
New-Item -Force -ItemType Directory -Path private | Out-Null
$folders=foreach($cmd in @('codex.exe','node.exe','git.exe')){Split-Path (Get-Command $cmd).Source}
@{folders=$folders} | ConvertTo-Json | Set-Content 'private/runtime.json' -Encoding utf8
$action=New-ScheduledTaskAction -Execute (Get-Command pwsh.exe).Source -WorkingDirectory $PSScriptRoot -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$PSScriptRoot+'\daily.ps1"')
$trigger=New-ScheduledTaskTrigger -Daily -At '11:00'
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 25)
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'StockUsaGPT-V1D-Discovery' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'V1-D daily GPT-6.3 research discovery'
