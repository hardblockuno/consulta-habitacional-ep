@echo off
title SIGEP - Backend + Cloudflare Tunnel (Emergencia)
echo ============================================================
echo   SIGEP - Puente de Emergencia con Cloudflare Tunnel
echo ============================================================
echo.
echo 1. Asegurate de tener DATABASE_URL y RESEND_API_KEY en backend\.env
echo 2. Iniciando servidor Django en http://127.0.0.1:8000 ...
start "SIGEP Backend Django" cmd /k "cd /d C:\Users\lucas\OneDrive\Desktop\SIGEP\backend && .venv\Scripts\python.exe manage.py runserver 0.0.0.0:8000 --noreload"

timeout /t 3 /nobreak >nul

echo 3. Iniciando Cloudflare Tunnel...
echo    Copia la URL https://xxxxx.trycloudflare.com que aparecera abajo,
echo    ponla en Render (consulta-habitacional-web -> VITE_API_BASE_URL = URL/api)
echo    y haz Manual Deploy en el frontend.
echo.
"C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://127.0.0.1:8000
pause
