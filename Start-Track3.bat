@echo off
setlocal
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
 echo Start Docker Desktop with Linux containers, then run this file again.
 pause
 exit /b 1
)
if not exist .env copy .env.example .env >nul
docker compose up --build -d --wait --wait-timeout 240
if errorlevel 1 (
 docker compose ps
 echo Inspect failed containers with docker compose logs --tail 60
 pause
 exit /b 1
)
start "" "http://localhost:8080"
start "" "http://localhost:3000/d/mumbai-sre"
echo Route planner at http://localhost:8080
echo Stop with docker compose down from this folder.
pause
