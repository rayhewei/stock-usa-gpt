$ErrorActionPreference='Stop'
$name='StockUsaGPT-V1-Dashboard-Publish'
$script=Join-Path $PSScriptRoot 'publish.ps1'
$pw=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe'
if(!(Test-Path -LiteralPath $pw)){throw 'PowerShell unavailable'}
if(!(Test-Path -LiteralPath "$PSScriptRoot/work/online-enabled")){throw 'Verify initial publication first'}
$prior=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if($prior -and ($prior.Actions.Count -ne 1 -or !$prior.Actions[0].Arguments.Contains($script))){throw 'Task name already used'}
$interval=New-TimeSpan -Hours 2
$trigger=New-ScheduledTaskTrigger -Once -At (Get-Date).Add($interval) -RepetitionInterval $interval
if(!$prior){
 $action=New-ScheduledTaskAction -Execute $pw -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$script+'"') -WorkingDirectory $PSScriptRoot
 $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 4)
 $principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
 Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Refresh verified Slack delivery evidence and publish the protected StockUSA dashboard' | Out-Null
}elseif($prior.Triggers.Count -ne 1 -or $prior.Triggers[0].Repetition.Interval -ne 'PT2H'){
 Set-ScheduledTask -TaskName $name -Trigger $trigger | Out-Null
}
$saved=Get-ScheduledTask -TaskName $name -ErrorAction Stop
if($saved.Triggers.Count -ne 1 -or [System.Xml.XmlConvert]::ToTimeSpan($saved.Triggers[0].Repetition.Interval) -ne $interval){
 throw 'Could not verify two-hour dashboard schedule'
}
if($saved.State -eq 'Ready'){Start-ScheduledTask -TaskName $name}
Get-ScheduledTaskInfo -TaskName $name | Select-Object TaskName,LastRunTime,NextRunTime,@{Name='Interval';Expression={$saved.Triggers[0].Repetition.Interval}}
