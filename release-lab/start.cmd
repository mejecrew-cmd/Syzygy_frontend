@echo off
setlocal
cd /d "%~dp0"
set "QA_NODE=node"
if exist "C:\UW\Tools\node-v24.22.3-win-x64\node.exe" set "QA_NODE=C:\UW\Tools\node-v24.22.3-win-x64\node.exe"
"%QA_NODE%" "..\..\Syzygy_backend\scripts\release-review\server.cjs" "%CD%"
if errorlevel 1 pause
endlocal
