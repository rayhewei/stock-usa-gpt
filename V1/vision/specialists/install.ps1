$ErrorActionPreference='Stop'
$name='StockUsaGPT-V1I-Specialists'
$script=Join-Path $PSScriptRoot 'run.ps1'
if(!(Test-Path -LiteralPath $script -PathType Leaf)){throw 'Specialist runner unavailable'}
$old=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if($old -and ($old.Actions.Count -ne 1 -or !$old.Actions[0].Arguments.Contains('"'+$script+'"'))){throw 'Task name occupied'}
$shell=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe'
if(!(Test-Path -LiteralPath $shell)){$shell=(Get-Process -Id $PID).Path}
$action=New-ScheduledTaskAction -Execute $shell -WorkingDirectory $PSScriptRoot -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$script+'"')
$triggers=foreach($at in @('18:10','19:55','21:15')){
 $trigger=New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Thursday,Friday,Saturday -At $at
 # New-ScheduledTaskTrigger can return UTC. Start from the explicit wall
 # time instead of relabeling those UTC hours as Beijing hours.
 $date=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([datetime]::UtcNow,'China Standard Time').ToString('yyyy-MM-dd')
 $trigger.StartBoundary=$date+'T'+$at+':00+08:00'
 $trigger
}
$settings=New-ScheduledTaskSettingsSet -Hidden -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 40)
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Description 'Six V1-I research specialists review frozen chart scores without GPU training or live alerts.' -Force
$actual=(Get-ScheduledTask -TaskName $name).Triggers | ForEach-Object {
 [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([datetimeoffset]::Parse($_.StartBoundary),'China Standard Time').ToString('HH:mm')
}
if(($actual -join ',') -ne '18:10,19:55,21:15'){throw "Unexpected Beijing triggers $actual"}
Write-Output "Verified Beijing schedule $actual"
