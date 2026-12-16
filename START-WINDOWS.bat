@echo off
setlocal EnableExtensions DisableDelayedExpansion
title CutScope - Local workspace
pushd "%~dp0" || goto no_folder
if not exist "app\app.py" goto missing_files
if not exist "math-guide.html" goto missing_files
set "PYTHONUTF8=1"
py -3 -c "import sys; sys.exit(sys.version_info[:2] < (3, 10))" >nul 2>&1
if not errorlevel 1 goto use_py
python -c "import sys; sys.exit(sys.version_info[:2] < (3, 10))" >nul 2>&1
if not errorlevel 1 goto use_python
python3 -c "import sys; sys.exit(sys.version_info[:2] < (3, 10))" >nul 2>&1
if not errorlevel 1 goto use_python3
echo Python 3.10 or newer is required. Install Python and enable the launcher or PATH.
echo For instructions, see README.md in this folder.
goto failed

:use_py
set "RUNNER=py -3"
goto run
:use_python
set "RUNNER=python"
goto run
:use_python3
set "RUNNER=python3"

:run
echo Starting CutScope. Keep this window open while using the app.
echo If the browser does not open, copy the address below. Press Ctrl+C to stop.
%RUNNER% -B -u "app\app.py" --open
if errorlevel 1 goto failed
popd
exit /b 0

:missing_files
echo Extract the complete ZIP before starting CutScope. Check app\app.py and math-guide.html.
:failed
popd
pause
exit /b 1

:no_folder
echo Cannot open the project directory. Extract the ZIP to a local folder and try again.
pause
exit /b 1
