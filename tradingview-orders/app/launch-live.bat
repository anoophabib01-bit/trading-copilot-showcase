@echo off
if exist "%~dp0logs\nt8-mode.flag" set "NT8_MODE=1"
REM ============================================================================
REM  launch-live.bat — relaunch helper that KEEPS live orders armed (2026-09-23)
REM
REM  WHY THIS FILE EXISTS. watchdog.js relaunches a dead server through
REM  launch.bat. launch.bat does not set TV_ALLOW_LIVE_ORDERS, so a server that
REM  came back from a crash came back UNABLE TO ACT: no unattended entry (the
REM  auto-submit refuses), no app-side stop and no per-trade stop (both check the
REM  flag before closing), and the oversize guard alarm-only.
REM
REM  That is the worst possible failure shape. The app looks completely healthy —
REM  badge says LIVE, watchers green, /health 200 — and the ONE thing Anoop was
REM  waiting for (the app taking the trade by itself) can never happen. Worse, if
REM  the crash lands while a position is OPEN, that position has no stop at all.
REM
REM  It had already happened twice unnoticed on 2026-09-22 (watchdog log 19:08:34
REM  and 19:22:06, both "relaunch via launch.bat"), which is how this was found.
REM
REM  So the watchdog now relaunches with this file when the session it is
REM  watching was armed, and with plain launch.bat when it was not. That keeps
REM  the original design intact — which shortcut you double-click is still the
REM  only thing that decides whether live orders are on — while making sure a
REM  crash cannot silently change that answer.
REM
REM  NOT for double-clicking. Use "START PAYOUTPARTNER (LIVE ORDERS).bat" instead;
REM  this one exists only so the watchdog can preserve a decision already made.
REM ============================================================================

set "TV_ALLOW_LIVE_ORDERS=1"
call "%~dp0launch.bat"
