@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  py -3.12 -m venv .venv || python -m venv .venv || goto error
)
.venv\Scripts\python.exe -m pip install -r requirements.txt || goto error
echo Open http://127.0.0.1:8080 after startup.
.venv\Scripts\python.exe -m uvicorn backend.main:app --port 8080 --no-access-log
:error
pause
