$ErrorActionPreference='Stop'
$name='StockUsaGPT-V1S-ML'
$script=Join-Path $PSScriptRoot 'run.ps1'
$prior=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if($prior -and !$prior.Actions.Arguments.Contains($script)){throw 'Another task owns this name'}
$pw=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe'
if(!(Test-Path -LiteralPath $pw)){$pw=(Get-Process -Id $PID).Path}
$action=New-ScheduledTaskAction -Execute $pw -WorkingDirectory $PSScriptRoot -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$script+'"')
$triggers=foreach($at in @('08:50','11:50','16:00','19:00')){
 New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Thursday,Friday,Saturday -At $at
}
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 100)
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Description 'V1-S1 through S8 local ML research, once per eligible close with retries and independent paper validation.' -Force
