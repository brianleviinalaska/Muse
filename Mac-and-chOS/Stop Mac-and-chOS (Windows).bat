@echo off
rem Stop the Mac-and-chOS desktop server started by the taskbar app.
rem Only stops it when the thing on port 5181 really is Mac-and-chOS.
setlocal
title Stop Mac-and-chOS
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { $info = Invoke-RestMethod -Uri 'http://127.0.0.1:5181/api/host-info' -TimeoutSec 2 } catch { $info = $null } " ^
  "if ($info -and $info.standalone) { " ^
  "  Get-NetTCPConnection -LocalPort 5181 -State Listen -ErrorAction SilentlyContinue | " ^
  "    Select-Object -ExpandProperty OwningProcess -Unique | " ^
  "    ForEach-Object { Stop-Process -Id $_ -ErrorAction SilentlyContinue }; " ^
  "  Write-Host 'Mac-and-chOS stopped. Click its taskbar icon to open it again.' " ^
  "} else { Write-Host 'Mac-and-chOS is not running.' }"
pause
endlocal
