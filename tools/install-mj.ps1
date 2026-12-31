$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$name='LixianMahjongServer'
$node=Join-Path $root 'tools\node\node.exe'
$action=New-ScheduledTaskAction -Execute $node -WorkingDirectory $root -Argument '--experimental-sqlite server/mj_server.mjs --host 127.0.0.1 --port 8796 --lan 8798 --udp 0'
$principal=New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount -RunLevel Limited
$settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -MultipleInstances IgnoreNew -RestartInterval (New-TimeSpan -Minutes 1) -RestartCount 10
Register-ScheduledTask -TaskName $name -Action $action -Principal $principal -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -Description 'Lixian Mahjong local and LAN server' -Force | Select-Object TaskName,State
