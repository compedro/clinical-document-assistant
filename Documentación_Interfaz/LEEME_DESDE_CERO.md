# Puesta en marcha desde cero (carpeta portable)

Esta carpeta contiene la **interfaz web** y el **backend mínimo** para probar el chat en otro ordenador.

## Contenido de esta carpeta

- `web/` → interfaz gráfica (HTML/CSS/JS)
- `app.py` → backend FastAPI (sirve la web y conecta con `llama-server`)
- `requirements.txt` → dependencias Python mínimas
- `COMANDO_ARRANQUE_LLAMA_SERVER.txt` → comando de ejemplo para arrancar el modelo
- `COMANDO_ARRANQUE_BACKEND.txt` → comando de ejemplo para arrancar backend/web
- `GUIA_INTERFAZ_Y_PUESTA_EN_MARCHA.md` → guía detallada
- `INSTRUCCIONES_USO.md` → instrucciones de uso de la interfaz

## Lo que NO incluye (hay que descargar/preparar aparte)

1. **Python 3.12+** instalado en el otro ordenador.
2. **Binarios de llama.cpp (`llama-server.exe`)** para Windows.
   - Descargar desde: https://github.com/ggml-org/llama.cpp/releases
3. **Modelo GGUF** (ejemplo usado en el proyecto): `Qwen3-8B-Q4_K_M.gguf` (~5 GB).
   - Descargar desde: https://huggingface.co/Qwen/Qwen3-8B-GGUF

## Estructura recomendada en el otro ordenador

Ejemplo:

```text
Proyecto/
├── app.py
├── requirements.txt
├── web/
├── llama-server/
│   ├── llama-server.exe
│   └── (DLLs necesarias)
└── modelos/
    └── Qwen3-8B-Q4_K_M.gguf
```

> Puedes usar otros nombres de carpetas, pero entonces ajusta las rutas de los comandos.

## Pasos (desde cero)

### 1) Crear entorno virtual e instalar dependencias

Abre PowerShell en la carpeta del proyecto:

```powershell
python -m venv .venv
& ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
& ".\.venv\Scripts\python.exe" -m pip install -r requirements.txt
```

Si PowerShell bloquea scripts, no uses `activate`; ejecuta siempre con `& ".\.venv\Scripts\python.exe" ...`

### 2) Arrancar el modelo (Terminal 1)

Ajusta las rutas y ejecuta:

```powershell
.\llama-server\llama-server.exe -m ".\modelos\Qwen3-8B-Q4_K_M.gguf" --host 127.0.0.1 --port 8080 --api-key sk-local-dev -ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0
```

- Si no tienes GPU NVIDIA/CUDA, quita `-ngl 99` (o ajusta según tu equipo).
- Deja esta terminal abierta.

### 3) Arrancar backend + web (Terminal 2)

```powershell
& ".\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Deja esta terminal abierta.

### 4) Abrir la interfaz

```text
http://127.0.0.1:8000
```

## Comprobaciones rápidas

- Backend OK: `http://127.0.0.1:8000/api/health` (debe devolver `"ok": true`)
- Modelo OK: `http://127.0.0.1:8080/health`

## Problemas comunes

- **Error de rutas con espacios (PowerShell):** usa `&` y comillas.
- **No se activa `.venv`:** usa el ejecutable directo `.\.venv\Scripts\python.exe`.
- **La web carga pero no responde:** revisa que `llama-server` esté encendido y que `uvicorn` no muestre errores.
- **Puerto ocupado:** cambia `--port 8000` (backend) o `--port 8080` (llama-server) y ajusta la configuración.

## Nota importante

Esta versión conecta la interfaz con el modelo, pero **no incluye RAG completo** (no recupera fragmentos de Qdrant ni usa embeddings `bge-m3`). Para RAG completo hay que añadir el pipeline de recuperación/indexación.
