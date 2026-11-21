# P0-F4 — durabilidad ante reinicio del runtime local: escribe, mata workerd/wrangler, reinicia y lee.
# Uso (PowerShell, en f4-hub-local):  ./restart-test.ps1 > ../evidencia/f4-persistencia-reinicio.txt
$ErrorActionPreference = 'Continue'
$proj = 'persist-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
function Start-Hub {
  $p = Start-Process -FilePath 'npx.cmd' -ArgumentList 'wrangler','dev','--local','--port','8799','--persist-to','.wrangler-state' -PassThru -WindowStyle Hidden -RedirectStandardOutput "$env:TEMP\p0-wr.log" -RedirectStandardError "$env:TEMP\p0-wr.err"
  for ($i = 0; $i -lt 40; $i++) { Start-Sleep 1; try { if ((Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8799/ -TimeoutSec 2).StatusCode -eq 404) { return $p } } catch { if ($_.Exception.Response) { return $p } } }
  throw 'hub no arrancó'
}
function Stop-Hub {
  Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*f4-hub-local*' -and ($_.Name -eq 'workerd.exe' -or $_.Name -eq 'node.exe') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep 2
}
Stop-Hub
"== arranque 1"; Start-Hub | Out-Null
"== escritura antes del corte"; node f4-test.mjs persist-write $proj | Select-String '"status"|"seq"|"pass"'
"== kill -9 de workerd y wrangler"; Stop-Hub
"== arranque 2 (mismo directorio de persistencia)"; Start-Hub | Out-Null
"== lectura tras reinicio"; node f4-test.mjs persist-read $proj | Select-String '"pass"|"events"|"status"|"currentVersion"'
Stop-Hub
"== hub parado"
