@echo off
REM ============================================================================
REM  PRIMARY launcher WITH live orders armed - V3 UI on port 7533.
REM  Same relationship to "START PAYOUTPARTNER V3.bat" as the old
REM  "START PAYOUTPARTNER (LIVE ORDERS).bat" has to "START PAYOUTPARTNER.bat": it only sets
REM  TV_ALLOW_LIVE_ORDERS=1, so which shortcut you click is what arms the order
REM  path, and it can never be left on silently.
REM ============================================================================
set "TV_ALLOW_LIVE_ORDERS=1"
call "%~dp0START PAYOUTPARTNER V3.bat"
