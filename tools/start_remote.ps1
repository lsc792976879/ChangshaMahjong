param([switch]$Stop)
$ErrorActionPreference='Stop'
$toggle=Join-Path $PSScriptRoot 'public-enabled.txt'
if($Stop){Set-Content -LiteralPath $toggle -Value 'off' -Encoding ascii;Write-Output 'Public sharing off';exit}
Set-Content -LiteralPath $toggle -Value 'on' -Encoding ascii
for($i=0;$i -lt 25;$i++){
  $state=Invoke-RestMethod -Uri 'http://127.0.0.1:8796/health' -TimeoutSec 3
  if($state.publicUrl){Write-Output ($state.publicUrl+'/');exit}
  Start-Sleep -Seconds 1
}
Write-Output 'Waiting for HTTPS relay. Check the Account page.'
