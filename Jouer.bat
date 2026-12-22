@echo off
title Aqua Rush
cd /d "%~dp0"
netstat -ano | findstr /c:":5183 " | findstr LISTENING >nul
if not errorlevel 1 (
  start "" http://localhost:5183/
  exit /b
)
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est introuvable. Installe-le depuis https://nodejs.org puis relance ce fichier.
  pause
  exit /b 1
)
if not exist node_modules\vite (
  echo Premiere installation, quelques minutes...
  call npm install
)
echo Aqua Rush demarre. Garde cette fenetre ouverte pendant que tu joues.
call node node_modules\vite\bin\vite.js build --logLevel error
node node_modules\vite\bin\vite.js preview --port 5183 --strictPort --open
echo.
echo Le jeu s'est arrete.
pause
