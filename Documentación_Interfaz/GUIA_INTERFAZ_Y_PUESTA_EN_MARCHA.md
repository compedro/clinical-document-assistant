# Guía de puesta en marcha desde cero (interfaz web + servidor + modelo)

Esta guía explica cómo levantar desde cero la interfaz web del proyecto y conectarla al modelo local para que el chat funcione.

> **Estado actual:** la solución funciona como chat web conectado a `llama-server` (Qwen3-8B).  
> **Aún no incluye RAG completo** (no recupera fragmentos de Qdrant/bge-m3 ni los inyecta en el prompt).

---

## 1. Qué componentes intervienen

- **`llama-server.exe`**: sirve el modelo LLM en local (puerto `8080`).
- **`app.py` (FastAPI)**: backend que sirve la web y expone la API (`/api/chat`, `/api/health`) (puerto `8000`).
- **`web/`**: interfaz gráfica (HTML/CSS/JS).
- **`.venv` (Python)**: entorno virtual con dependencias para ejecutar `app.py`.

Flujo:
1. Navegador → `http://127.0.0.1:8000` (UI)
2. UI → `POST /api/chat` (FastAPI)
3. FastAPI → `http://127.0.0.1:8080/v1/chat/completions` (llama-server)
4. Respuesta en streaming (SSE) de vuelta a la UI

---

## 2. Archivos necesarios (mínimo para que funcione la interfaz)

### Creados para la interfaz/backend
- `web/index.html`
- `web/css/styles.css`
- `web/js/config.js`
- `web/js/api.js`
- `web/js/app.js`
- `web/DECISIONES_DISENO.md`
- `app.py`

### Necesarios del proyecto (ya existentes)
- Modelo GGUF: `Modelos\Qwen3-8B-Q4_K_M.gguf` (o ruta equivalente)
- Binario de `llama-server.exe` (carpeta `llama-server\` o la que uses)
- `rag_bge_m3\requirements.txt` (para instalar dependencias base del entorno)

---

## 3. Puesta en marcha desde cero (recomendado)

## 3.1. Requisitos previos

- Windows 11
- Python 3.12 instalado (o Python disponible en `PATH`)
- Modelo `Qwen3-8B-Q4_K_M.gguf` descargado
- Binarios de `llama.cpp` / `llama-server.exe` descomprimidos

### Comprobar Python

```powershell
python --version
```

Si no funciona, prueba:

```powershell
py --list-paths
```

---

## 3.2. Crear el entorno virtual desde cero (primera vez o si está roto)

> Haz esto si no existe `.venv` o si ves errores como `Activate.ps1 disabled` / `python.exe not found` apuntando a otra ruta.

```powershell
cd "D:\Users\Alumno Mañana\Documents\Proyecto\rag_bge_m3"
Remove-Item -Recurse -Force .venv -ErrorAction SilentlyContinue
python -m venv .venv
```

Si `python` no funciona:

```powershell
py -3.12 -m venv .venv
```

### Instalar dependencias

```powershell
& ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
& ".\.venv\Scripts\python.exe" -m pip install -r requirements.txt
& ".\.venv\Scripts\python.exe" -m pip install fastapi uvicorn
```

> Nota: para el backend mínimo de la interfaz bastan `fastapi`, `uvicorn` y `httpx` (normalmente ya está en `requirements.txt`).

---

## 3.3. Iniciar el modelo (llama-server) — Terminal 1

Abre una terminal PowerShell y ejecuta:

```powershell
cd "D:\Users\Alumno Mañana\Documents\Proyecto\llama-server"
.\llama-server.exe -m "..\Modelos\Qwen3-8B-Q4_K_M.gguf" --host 127.0.0.1 --port 8080 --api-key sk-local-dev -ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0
```

Qué significa (resumen):
- `--host 127.0.0.1 --port 8080`: servidor local en puerto 8080
- `--api-key sk-local-dev`: clave local (debe coincidir con `app.py`)
- `-ngl 99`: descarga capas a GPU
- `-fa on`: Flash Attention
- `--parallel 4 -c 8192`: concurrencia y contexto

Deja esta terminal abierta.

### Verificación rápida del modelo
En el navegador:

```text
http://127.0.0.1:8080/health
```

---

## 3.4. Iniciar el backend + interfaz web (FastAPI) — Terminal 2

Abre otra terminal PowerShell:

```powershell
cd "D:\Users\Alumno Mañana\Documents\Proyecto"
& ".\rag_bge_m3\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Deja esta terminal abierta.

### Verificación rápida del backend
En el navegador:

```text
http://127.0.0.1:8000/api/health
```

Debe devolver un JSON con `"ok": true`.

---

## 3.5. Abrir la interfaz

```text
http://127.0.0.1:8000
```

Importante:
- No abras `index.html` con doble clic.
- Usa siempre la URL servida por FastAPI.

---

## 4. Arranque rápido (cuando ya está todo instalado)

### Terminal 1 (modelo)
```powershell
cd "D:\Users\Alumno Mañana\Documents\Proyecto\llama-server"
.\llama-server.exe -m "..\Modelos\Qwen3-8B-Q4_K_M.gguf" --host 127.0.0.1 --port 8080 --api-key sk-local-dev -ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0
```

### Terminal 2 (web/backend)
```powershell
cd "D:\Users\Alumno Mañana\Documents\Proyecto"
& ".\rag_bge_m3\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
```

### Navegador
```text
http://127.0.0.1:8000
```

---

## 5. Configuración (app.py)

`app.py` admite variables de entorno (opcionales):

- `LLAMA_SERVER_URL` (default: `http://127.0.0.1:8080/v1/chat/completions`)
- `LLAMA_API_KEY` (default: `sk-local-dev`)
- `MODEL_NAME` (default: `qwen3-8b`)
- `REQUEST_TIMEOUT_SECONDS` (default: `120`)
- `SYSTEM_PROMPT` (prompt por defecto)

Ejemplo (PowerShell, antes de arrancar uvicorn):

```powershell
$env:LLAMA_API_KEY="sk-local-dev"
$env:LLAMA_SERVER_URL="http://127.0.0.1:8080/v1/chat/completions"
```

---

## 6. Solución de problemas (errores vistos)

## 6.1 PowerShell bloquea `Activate.ps1`

Error típico:
- `cannot be loaded because running scripts is disabled`

### Solución recomendada (sin activar venv)
Usa directamente el Python del `.venv`:

```powershell
& ".\rag_bge_m3\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
```

### Alternativa temporal (solo sesión actual)
```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

---

## 6.2 `.venv` roto (apunta a Python de otro equipo)

Error típico:
- `did not find executable at 'C:\Users\Carolina\...\Python313\python.exe'`

### Solución
Recrear el entorno virtual (ver sección **3.2**).

---

## 6.3 Error por espacios en la ruta (`Alumno Mañana`)

Error típico:
- `El término 'D:\Users\Alumno' no se reconoce...`

### Solución (PowerShell)
Usar `&` y comillas:

```powershell
& "D:\Users\Alumno Mañana\Documents\Proyecto\rag_bge_m3\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
```

---

## 6.4 La página carga pero el chat no responde

Comprobar en este orden:

1. `llama-server` sigue activo (`http://127.0.0.1:8080/health`)
2. `uvicorn` sigue activo (`http://127.0.0.1:8000/api/health`)
3. Abriste la web en `http://127.0.0.1:8000` (no `index.html` local)
4. Recarga con `Ctrl + F5`
5. Revisa `F12 -> Console` y `F12 -> Network` (`/api/chat`)
6. Revisa la terminal de `uvicorn` (traceback)

### Caso real corregido (interfaz)
- Error: `Uncaught SyntaxError: unexpected token: ')' app.js:141:51`
- Causa: un `*/` dentro de un comentario JSDoc cerraba el comentario antes de tiempo.
- Solución: corregido en `web/js/app.js`.

---

## 6.5 404 en `/health`

Si pruebas:

```text
http://127.0.0.1:8000/health
```

y devuelve 404, es normal en este backend. El endpoint correcto es:

```text
http://127.0.0.1:8000/api/health
```

---

## 7. Estado actual y siguiente paso

### Ya funciona
- Interfaz web en navegador
- Backend FastAPI sirviendo la web y la API
- Chat conectado al modelo local por `llama-server`

### Falta para RAG completo
- Cargar `BAAI/bge-m3` y Qdrant embebido
- Recuperar fragmentos (`Top-K`) por consulta
- Inyectar contexto en el prompt
- Devolver/citar fuentes recuperadas de forma estructurada

---

## 8. Referencias rápidas

- `app.py` → backend mínimo (UI + proxy a llama-server)
- `web/` → interfaz gráfica
- `web/DECISIONES_DISENO.md` → decisiones de diseño
- `INSTRUCCIONES_USO.md` → guía de uso para usuario final
- `GUIA_INTERFAZ_Y_PUESTA_EN_MARCHA.md` → esta guía (puesta en marcha desde cero)
