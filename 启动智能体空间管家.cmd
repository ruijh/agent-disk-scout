@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 Agent Disk Scout（智能体 C 盘空间管家）...
node "%~dp0src\server.mjs"
