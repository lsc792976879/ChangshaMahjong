$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$node=Join-Path $root 'tools\node\node.exe'
function Test-MahjongServer {
    try { return (Invoke-RestMethod 'http://127.0.0.1:8796/health' -TimeoutSec 2).service -eq 'lixian-v2' }
    catch {return $false}
}
if(Test-MahjongServer){exit 0}
$proc=Start-Process -FilePath $node -WorkingDirectory $root -ArgumentList '--experimental-sqlite server/mj_server.mjs --host 127.0.0.1 --port 8796 --lan 8798 --udp 0' -WindowStyle Hidden -PassThru
$proc.WaitForExit()
exit $proc.ExitCode
