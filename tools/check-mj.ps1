param([switch]$Reload)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$report=Join-Path $root 'server\logs\startup-check.json'
try {
  $name='LixianMahjongServer'
  $t=Get-ScheduledTask -TaskName $name
  if ($t.Actions.Execute -ne (Join-Path $root 'tools\node\node.exe') -or $t.Actions.WorkingDirectory -ne $root -or $t.Actions.Arguments -ne '--experimental-sqlite server/mj_server.mjs --host 127.0.0.1 --port 8796 --lan 8798 --udp 0'){throw 'Different task configuration'}
  if($Reload -and $t.State -eq 'Running'){
    Stop-ScheduledTask -TaskName $name
    for($i=0;$i -lt 20;$i++){
      Start-Sleep -Milliseconds 300
      $t=Get-ScheduledTask -TaskName $name
      if($t.State -ne 'Running'){break}
    }
  }
  if($t.State -ne 'Running' -and !(Get-NetTCPConnection -LocalPort 8796 -State Listen -ErrorAction SilentlyContinue)){
    Start-ScheduledTask -TaskName $name
    Start-Sleep -Seconds 3
  }
  $info=Get-ScheduledTaskInfo -TaskName $name
  [PSCustomObject]@{Updated=Get-Date;State=(Get-ScheduledTask -TaskName $name).State.ToString();Trigger=$t.Triggers.CimClass.CimClassName;Enabled=$t.Settings.Enabled;Account=$t.Principal.UserId;Result=$info.LastTaskResult} | ConvertTo-Json |Set-Content -LiteralPath $report
} catch {$_.Exception.Message |Set-Content -LiteralPath $report;exit 1}
