@echo off
REM ============================================================================
REM  SIM101 OVERSIZE GUARD TEST  (NT8_BRIDGE/OVERSIZE-GUARD-NT8-PLAN.md, phase 1)
REM  Run OUTSIDE your trading session. NOT your daily launcher.
REM
REM  What is different from "START NINJATRADER MODE.bat":
REM   - NT8_ORDERS_LIVE=1: the app may send orders. The bridge still allows ONLY
REM     the orderAccount in bridge.config, and this script refuses to start unless
REM     that is Sim101.
REM   - Its own port (7534), data folder (DATA-SIMTEST), sessions folder and config.
REM     Your live app on 7533, your journals and your real config are not touched.
REM   - Reads Sim101, mode funded (size cap 2), Telegram off, no watchdog.
REM  To stop: close the "SIM101 GUARD TEST" window.
REM ============================================================================
setlocal
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "BRIDGECFG=%USERPROFILE%\Documents\NinjaTrader 8\bridge\bridge.config"
set "TESTDIR=%ROOT%\DATA-SIMTEST"

REM --- Safety 1: the bridge must only allow Sim101 ---
powershell -NoProfile -Command "if (Select-String -LiteralPath $env:BRIDGECFG -Pattern '^\s*orderAccount\s*=\s*Sim101\s*$' -Quiet) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo.
  echo  STOPPED: bridge.config does not say orderAccount=Sim101.
  echo  This test only runs when the bridge can reach Sim101 and nothing else.
  echo  File: %BRIDGECFG%
  pause
  exit /b 1
)
powershell -NoProfile -Command "if (Select-String -LiteralPath $env:BRIDGECFG -Pattern '^\s*ordersEnabled\s*=\s*true\s*$' -Quiet) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo.
  echo  STOPPED: bridge.config does not say ordersEnabled=true, so nothing could be sent.
  pause
  exit /b 1
)

REM --- Safety 2: port 7534 must be free (never take over the live app on 7533) ---
netstat -ano | findstr /R /C:":7534 .*LISTENING" >nul
if not errorlevel 1 (
  echo.
  echo  STOPPED: something is already on port 7534. Close the old test window first.
  pause
  exit /b 1
)

if not exist "%TESTDIR%" mkdir "%TESTDIR%"
node "%ROOT%\scripts\simtest-config.js" "%TESTDIR%\simtest-config.json" "%TESTDIR%"
if errorlevel 1 ( echo  STOPPED: could not write the test config. & pause & exit /b 1 )

set "NT8_MODE=1"
set "NT8_ORDERS_LIVE=1"
set "MNQ_UI=v3"
set "MNQ_PORT=7534"
set "MNQ_DATA_DIR=%TESTDIR%"
set "MNQ_SESSIONS_DIR=%TESTDIR%\sessions"
set "MNQ_CONFIG_PATH=%TESTDIR%\simtest-config.json"

cd /d "%ROOT%\app"
start "SIM101 GUARD TEST (orders live on Sim101 only)" cmd /k "node server.js"
echo.
echo  Sim101 guard test is starting on http://localhost:7534/live/
echo  Orders: Sim101 only. Size cap: 2. Logs:
echo    %TESTDIR%\protocols\oversize-guard.jsonl
echo    %USERPROFILE%\Documents\NinjaTrader 8\bridge\orders.jsonl
timeout /t 6 >nul
start "" "http://localhost:7534/live/"
endlocal
