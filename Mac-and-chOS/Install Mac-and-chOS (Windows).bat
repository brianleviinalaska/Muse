@echo off
rem Install Mac-and-chOS as an openable Windows app: creates a
rem Start Menu + Desktop shortcut named Mac-and-chOS with its logo.
rem It opens in its own app window (Edge app mode), not a browser tab.
rem Right-click the shortcut and choose "Pin to taskbar" to keep it
rem on the taskbar. It never appears inside Mac-and-chOS itself.
setlocal
cd /d "%~dp0"
title Install Mac-and-chOS
echo Installing Mac-and-chOS...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = (Get-Location).Path; " ^
  "$shell = New-Object -ComObject WScript.Shell; " ^
  "$targets = @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop')); " ^
  "foreach ($dir in $targets) { " ^
  "  $link = $shell.CreateShortcut((Join-Path $dir 'Mac-and-chOS.lnk')); " ^
  "  $link.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'; " ^
  "  $link.Arguments = '\"' + (Join-Path $root 'Open Mac-and-chOS.vbs') + '\"'; " ^
  "  $link.WorkingDirectory = $root; " ^
  "  $link.IconLocation = (Join-Path $root 'Mac-and-chOS.ico') + ',0'; " ^
  "  $link.Description = 'Open Mac-and-chOS'; " ^
  "  $link.Save(); " ^
  "} " ^
  "Write-Host 'Created Mac-and-chOS shortcuts in the Start Menu and on the Desktop.'"

if errorlevel 1 (
  echo.
  echo Something went wrong creating the shortcuts.
  pause
  exit /b 1
)

echo.
echo Done. Mac-and-chOS is now in your Start Menu and on your Desktop
echo with its logo. To keep it on the taskbar: right-click the
echo Mac-and-chOS shortcut and choose "Pin to taskbar".
echo.
set /p "REPLY=Press Enter to open Mac-and-chOS now, or type n and press Enter to finish: "
if /i "%REPLY%"=="n" goto done
start "" wscript.exe "%~dp0Open Mac-and-chOS.vbs"
:done
endlocal
