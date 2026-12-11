@echo off
rem Opens the Lap Matcher in its own window (no console window: conhost --headless runs PowerShell invisibly).
start "" "%windir%\System32\conhost.exe" --headless powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Lap Matcher App.ps1"
