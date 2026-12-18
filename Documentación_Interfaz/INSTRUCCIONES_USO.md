# Instrucciones de uso — Asistente Clínico Documental

## 1. Qué es esta herramienta

Esta interfaz web permite consultar un asistente basado en IA sobre **colangiocarcinoma y tumores de vías biliares**.

El objetivo del proyecto es responder con apoyo en documentación clínica consolidada (guías ESMO, consenso clínico 2026 y materiales ATUVIBI) mediante una arquitectura RAG local.

> **Aviso importante:** la herramienta es orientativa e informativa. **No sustituye** la valoración de un profesional sanitario ni debe usarse para urgencias médicas.

---

## 2. Estado actual (importante)

- **Interfaz web:** disponible y funcional.
- **Conexión con modelo local (llama-server / Qwen3-8B):** funcional.
- **RAG completo (recuperación en Qdrant + bge-m3):** pendiente de integrar en el backend actual (`app.py`).

Esto significa que el chat puede responder, pero **aún no está garantizado** que todas las respuestas estén fundamentadas en fragmentos recuperados de la base documental hasta completar la integración RAG.

---

## 3. Requisitos antes de usar

Asegúrate de tener:

- El modelo GGUF en `Modelos\` (ej. `Qwen3-8B-Q4_K_M.gguf`)
- `llama-server.exe` disponible en la carpeta del proyecto
- Python + entorno virtual (`rag_bge_m3\.venv`) con dependencias instaladas
- `app.py` en la raíz del proyecto
- Carpeta `web/` con la interfaz

---

## 4. Cómo iniciar el sistema

Debes abrir **2 terminales PowerShell**.

### Terminal 1 — Iniciar el modelo (llama-server)

```powershell
cd "D:\Users\Alumno Mañana\Documents\Proyecto\llama-server"
.\llama-server.exe -m "..\Modelos\Qwen3-8B-Q4_K_M.gguf" --host 127.0.0.1 --port 8080 --api-key sk-local-dev -ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0
```

Deja esta terminal abierta.

### Terminal 2 — Iniciar backend + web (FastAPI/Uvicorn)

```powershell
cd "D:\Users\Alumno Mañana\Documents\Proyecto"
& ".\rag_bge_m3\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Deja esta terminal abierta.

### Abrir la interfaz

En el navegador:

```text
http://127.0.0.1:8000
```

> No abras `web/index.html` con doble clic. Usa siempre la URL de `localhost:8000`.

---

## 5. Cómo usar la interfaz

### 5.1. Enviar una consulta

1. Escribe tu pregunta en el cuadro inferior.
2. Pulsa **Enviar** (o presiona `Enter`).
3. La respuesta aparecerá en el chat en tiempo real (streaming).

Atajos:
- `Enter`: enviar mensaje
- `Shift + Enter`: salto de línea

### 5.2. Usar consultas sugeridas

En el panel lateral hay botones con preguntas de ejemplo.  
Haz clic en una sugerencia para enviarla rápidamente.

### 5.3. Detener una respuesta

Mientras el asistente está respondiendo, pulsa **Detener** para cancelar la generación.

### 5.4. Iniciar una nueva conversación

Pulsa **Nueva consulta** para limpiar el chat y empezar otra conversación.

### 5.5. Uso en móvil/tableta

En pantallas pequeñas, abre el panel lateral con el botón de menú (icono de tres líneas).  
Puedes cerrarlo tocando fuera del panel o pulsando `Esc`.

---

## 6. Cómo formular buenas preguntas

Para obtener respuestas más útiles, escribe preguntas concretas e indica el contexto clínico cuando sea posible.

### Recomendado
- Especificar tema: diagnóstico, síntomas, tratamiento, biomarcadores, etc.
- Mencionar términos clínicos concretos: `IDH1`, `FGFR2`, `ivosidenib`, `pemigatinib`, etc.
- Pedir un formato claro: “resume en puntos”, “indica opciones de primera línea”, etc.

### Ejemplos de consultas
- `¿Qué terapias dirigidas existen para mutaciones de IDH1 y FGFR2 en colangiocarcinoma?`
- `¿Cuáles son los síntomas de una obstrucción biliar?`
- `¿Qué pruebas diagnósticas se recomiendan para el colangiocarcinoma?`
- `¿Qué opciones de tratamiento sistémico de primera línea existen?`
- `Resume en puntos los signos clínicos más frecuentes en la presentación inicial.`

### Evitar
- Preguntas muy vagas (“dime todo sobre esto”)
- Consultas fuera del dominio (otros cánceres/temas no cubiertos por la base documental)
- Solicitudes de decisiones médicas personalizadas para un paciente real

---

## 7. Cómo interpretar las respuestas

- **Respuesta en streaming:** el texto aparece progresivamente.
- **Fuentes (cuando aparezcan):** la interfaz muestra etiquetas de “Fuentes” si la respuesta incluye una línea tipo `Fuentes: ...`
- **Mensajes de error:** si falla la conexión con backend/modelo, la interfaz mostrará un aviso y permitirá reintentar.
- **Límite del sistema:** si la información no está disponible en la documentación (cuando el RAG esté integrado), el asistente debe indicarlo explícitamente.

---

## 8. Limitaciones y buenas prácticas

- No usar como herramienta de diagnóstico o prescripción.
- Verificar siempre la información con la fuente clínica original.
- No introducir datos personales o identificativos de pacientes.
- Tener en cuenta que el sistema puede tardar más si hay varias consultas simultáneas.
- Si una respuesta parece incompleta, reformula la pregunta con más detalle.

---

## 9. Comprobaciones rápidas si algo falla

### 9.1 Comprobar backend
Abrir en navegador:

```text
http://127.0.0.1:8000/api/health
```

Debe responder JSON con `"ok": true`.

### 9.2 Comprobar llama-server
Abrir en navegador:

```text
http://127.0.0.1:8080/health
```

Si no responde, revisa la Terminal 1 (llama-server).

### 9.3 Si la página carga pero no responde al enviar
- Recargar con `Ctrl + F5`
- Abrir `F12` → **Console** y **Network**
- Revisar la Terminal 2 (uvicorn) para ver errores

---

## 10. Errores comunes (rápido)

### PowerShell no permite activar `.venv`
Usa el ejecutable directo del entorno:

```powershell
& ".\rag_bge_m3\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
```

### Error por ruta con espacios (`Alumno Mañana`)
En PowerShell usa `&` y comillas:

```powershell
& "D:\Users\Alumno Mañana\Documents\Proyecto\rag_bge_m3\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
```

### El `.venv` está roto (apunta a Python de otro equipo)
Recrearlo:

```powershell
cd "D:\Users\Alumno Mañana\Documents\Proyecto\rag_bge_m3"
Remove-Item -Recurse -Force .venv
python -m venv .venv
& ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
& ".\.venv\Scripts\python.exe" -m pip install -r requirements.txt
& ".\.venv\Scripts\python.exe" -m pip install fastapi uvicorn
```

---

## 11. Referencias internas del proyecto

- `GUIA_INTERFAZ_Y_PUESTA_EN_MARCHA.md` → puesta en marcha técnica y resolución de problemas
- `web/DECISIONES_DISENO.md` → decisiones de diseño de la interfaz
- `app.py` → backend mínimo (UI + conexión a llama-server)
- `web/` → interfaz web (HTML/CSS/JS)
