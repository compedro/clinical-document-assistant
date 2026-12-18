# Decisiones de diseño e implementación — Interfaz gráfica web

## 1. Contexto y objetivo

Este documento describe las decisiones de diseño y la estructura de la interfaz gráfica creada para el proyecto **Clinical Document Assistant** (asistente clínico documental basado en RAG sobre colangiocarcinoma y tumores de vías biliares).

La interfaz se ha implementado como una web estática en **HTML, CSS y JavaScript puro** (sin frameworks ni dependencias de compilación), alineada con la arquitectura definida en la documentación del proyecto:

- **Backend previsto:** `app.py` con FastAPI.
- **Inferencia:** `llama-server.exe` con `Qwen3-8B` (`Q4_K_M`).
- **Recuperación:** `BAAI/bge-m3` + Qdrant embebido (modo local).
- **Uso:** consultas humanas externas, con respuestas en *streaming* y citación de fuentes documentales.
- **Restricción operativa:** despliegue local en Windows 11 sin privilegios de administrador.

El objetivo de la interfaz es ofrecer un punto de acceso claro, profesional y robusto para realizar consultas clínicas sobre la base documental, manteniendo controles de seguridad comunicativa (aviso sanitario, abstención visible, trazabilidad de fuentes).

---

## 2. Alcance de lo creado

Se han creado únicamente archivos nuevos dentro de la carpeta `web/`, sin modificar archivos existentes del proyecto.

### Estructura creada

```text
web/
├── index.html                  # Estructura semántica de la interfaz
├── css/
│   └── styles.css              # Estilos completos, responsive y accesibilidad
├── js/
│   ├── config.js               # Configuración centralizada (API, límites, textos)
│   ├── api.js                  # Cliente HTTP/streaming para comunicación con backend
│   └── app.js                  # Lógica de UI, estado, renderizado seguro y eventos
└── DECISIONES_DISENO.md        # Este documento
```

> Nota: las carpetas `web/assets/` ya existían en el workspace; no se han modificado. El favicon se ha incrustado como SVG en `index.html` para evitar dependencias binarias.

---

## 3. Decisiones de diseño visual

### 3.1. Identidad visual clínica y sobria

- **Paleta principal:** verdes azulados (teal) + neutros claros.
  - Primario: `#0f6f78` (botones, acentos, estado activo).
  - Fondo: `#f4f8f8` (limpio, bajo contraste agresivo).
  - Superficies: blanco (`#ffffff`) para mensajes y paneles.
- **Motivo:** transmite contexto sanitario/fiable sin recurrir a colores alarmistas; mantiene buena legibilidad para lectura prolongada.
- **Aviso clínico:** bloque de advertencia en tono ámbar suave (no rojo) para señalar limitación informativa sin generar alarma visual excesiva.

### 3.2. Tipografía

- **Sans principal:** `Source Sans 3` (Google Fonts) con fallback al sistema (`Segoe UI`, `Roboto`, `Arial`).
- **Serif para títulos/marca:** `Source Serif 4` con fallback (`Georgia`, `Times New Roman`).
- **Motivo:**
  - `Source Sans 3` ofrece excelente legibilidad en interfaz y tamaños pequeños.
  - El toque serif en marca/título aporta carácter institucional/clínico sin afectar la lectura del chat.
- **Robustez offline:** si no hay conexión para cargar Google Fonts, el diseño mantiene una tipografía del sistema legible gracias a la pila de fallbacks.

### 3.3. Layout y jerarquía

- **Estructura de dos zonas:** panel lateral informativo + área principal de conversación.
- **Panel lateral:** contexto del sistema, consultas sugeridas, aviso importante y estado de conexión.
- **Área principal:** cabecera, historial de mensajes y compositor de entrada.
- **Motivo:** separa contexto fijo (qué hace el sistema y sus límites) del flujo conversacional, reduciendo ambigüedad para usuarios externos.

### 3.4. Diseño conversacional

- **Mensajes del usuario** alineados a la derecha (fondo verde claro).
- **Mensajes del asistente** alineados a la izquierda (fondo blanco).
- **Avatar/icono por rol** para escaneo visual rápido.
- **Mensaje de bienvenida** con instrucciones de uso y límite del sistema (solo responde con base documental).
- **Indicador de escritura (tres puntos)** y **cursor de streaming** para feedback inmediato.

### 3.5. Responsive (móvil/tableta/escritorio)

- **Desktop (> 900px):** sidebar fija visible.
- **Tablet/móvil (<= 900px):** sidebar se convierte en panel deslizable con overlay y botón de menú.
- **Móvil pequeño (<= 680px / <= 420px):** se compactan paddings, se ocultan textos auxiliares de botones, se preserva el área útil de chat.
- **Motivo:** la interfaz debe funcionar en pantallas de distintos tamaños (puesto de trabajo, portátil, dispositivo auxiliar).

---

## 4. Decisiones de experiencia de usuario (UX)

### 4.1. Flujo de consulta simple

- Entrada principal con `textarea` multilínea.
- Envío con botón o con `Enter` (salto de línea con `Shift + Enter`).
- Botón de **Nueva consulta** para reiniciar la conversación.
- **Consultas sugeridas** en el panel lateral para facilitar el primer uso y orientar al dominio válido.

### 4.2. Transparencia del estado

- **Punto de estado** (listo / generando / error) + texto en sidebar.
- **Región `aria-live`** (`sr-status`) para anuncios accesibles.
- Botón **Detener** visible solo durante la generación para cancelar la respuesta en curso.

### 4.3. Gestión de errores orientada a recuperación

- Si falla la conexión o el backend devuelve error, se muestra un mensaje claro en la propia conversación.
- Cuando no hay contenido parcial, se ofrece botón **Reintentar consulta**.
- Si hay contenido parcial y luego falla el stream, se conserva el texto parcial y se añade un mensaje de error separado.
- **Motivo:** evitar pérdida de información útil y facilitar recuperación sin recargar la página.

### 4.4. Seguridad comunicativa (dominio clínico)

- Aviso permanente en sidebar y nota bajo el compositor: la herramienta es informativa y no sustituye criterio médico profesional.
- El mensaje de bienvenida indica explícitamente que la respuesta se basa en fragmentos recuperados y que se declarará la ausencia de información cuando corresponda.
- Se reservan estilos para alertas en línea (`inline-alert`) por si el backend envía avisos de dominio/urgencia (extensión futura).

---

## 5. Decisiones técnicas de implementación

### 5.1. HTML semántico y accesible (`index.html`)

Decisiones principales:
- `lang="es"` y metadatos adecuados (`charset`, `viewport`, `description`, `color-scheme`).
- Estructura semántica: `aside` (panel), `header` (topbar), `main` (chat), `footer` (compositor).
- **Skip link** para saltar al campo de consulta.
- Etiquetas y atributos ARIA:
  - `aria-label` en zonas clave.
  - `aria-live="polite"` para historial y `role="status"` para anuncios.
  - `aria-controls`/`aria-expanded` en botón de menú móvil.
- `textarea` con `maxlength="2000"` y contador visible.
- `noscript` con aviso claro (la interfaz requiere JS para streaming).
- Carga de JS como módulo (`type="module"`), facilitando separación por responsabilidades.

### 5.2. CSS modular por secciones (`css/styles.css`)

Decisiones principales:
- **Tokens CSS (`:root`)** para colores, tipografía, radios, sombras y layout: facilita mantenimiento y cambios de tema.
- Organización por bloques numerados (tokens, reset, layout, sidebar, topbar, chat, compositor, responsive, motion, scrollbar).
- **Accesibilidad visual:**
  - estilos `:focus-visible` consistentes;
  - contraste razonable en texto y bordes;
  - tamaños de toque adecuados en botones.
- **Estados de UI:** loading/ready/error (punto de estado), contador cerca/del límite, botón deshabilitado, error en burbuja.
- **Responsive:** media queries a 1100/900/680/420 px.
- **Preferencias de movimiento:** `prefers-reduced-motion: reduce` desactiva animaciones/transiciones no esenciales.
- **Scrollbars discretos** (WebKit/Chromium) para mejorar estética sin romper usabilidad.

### 5.3. Configuración centralizada (`js/config.js`)

Decisiones principales:
- Un único punto para parámetros de integración:
  - `API_BASE_URL` (vacío por defecto para mismo origen con FastAPI).
  - endpoints (`/api/chat`, `/api/health`).
  - timeout, límite de historial, límite de caracteres, flags de UI.
- **Motivo:** cuando exista `app.py`/FastAPI, la adaptación se hace cambiando configuración, no la lógica.
- Se documenta el contrato esperado de la API y los formatos de streaming tolerados.

### 5.4. Cliente API robusto (`js/api.js`)

Decisiones principales:
- Clase `ApiError` con `status/code/details/cause` para manejo consistente de errores.
- `buildUrl()` para componer rutas con `API_BASE_URL`.
- `createRequestSignal()` combina **timeout** + **AbortController** externo (cancelación por usuario).
- `checkHealth()` no bloqueante para comprobar disponibilidad del backend.
- `streamChat()` soporta varios formatos de respuesta (tolerancia de integración):
  - **SSE** (`text/event-stream`, líneas `data: ...`, `[DONE]`).
  - **NDJSON** (JSON por línea).
  - **JSON no streaming**.
  - **Texto plano chunked** (fallback).
- Normalización de payload (`parseStreamPayload`) para formatos comunes:
  - `delta`, `content`, `text`, `token`, `response`, `message.content`, `choices[].delta.content` (estilo OpenAI/llama.cpp).
  - extracción opcional de `sources` y `meta` (warning/domain/urgency).
- Manejo explícito de estados:
  - timeout (`TIMEOUT`),
  - cancelación usuario (`ABORTED`),
  - error HTTP (`HTTP_ERROR`),
  - error de red (`NETWORK_ERROR`).
- **Motivo:** el backend FastAPI aún no está implementado; el cliente queda preparado para integrarse con mínimo acoplamiento.

### 5.5. Lógica de aplicación y renderizado seguro (`js/app.js`)

Decisiones principales:
- **Estado explícito** (`messages`, `isStreaming`, `activeController`, `activeAssistantMessageId`).
- Cacheo de referencias DOM y validación de elementos requeridos al iniciar.
- **Renderizado seguro (anti-XSS):**
  - todo contenido dinámico se escapa con `escapeHtml()` antes de insertarse;
  - el formateo mínimo (negritas, listas, párrafos) se aplica sobre texto escapado;
  - no se inserta HTML crudo procedente del modelo/servidor.
- **Formateo útil para respuestas clínicas:**
  - párrafos y saltos de línea;
  - listas `-`/`*` y numeradas;
  - detección de líneas `Fuentes:` / `Fuente:` para extraer y mostrar citas como etiquetas.
- **Streaming UX:**
  - burbuja asistente en tiempo real;
  - cursor de streaming;
  - auto-scroll inteligente (solo si el usuario está cerca del final o al forzar).
- **Control de envío:**
  - bloqueo de input/botón durante streaming;
  - botón detener (AbortController);
  - sugerencias deshabilitadas durante streaming.
- **Historial enviado al backend:** se recorta a `MAX_HISTORY_MESSAGES` para limitar tamaño de petición/contexto.
- **Sidebar móvil:** apertura/cierre con botón, overlay, `Escape` y reset al cambiar a escritorio.
- **Health check inicial no bloqueante:** intenta `/api/health` pero no impide usar la UI.

---

## 6. Contrato de integración propuesto con FastAPI

La interfaz queda preparada para conectarse a un backend con el siguiente contrato recomendado.

### 6.1. Endpoint de chat (streaming)

- **Método:** `POST`
- **Ruta:** `/api/chat`
- **Request JSON:**

```json
{
  "message": "¿Qué terapias dirigidas existen para IDH1 y FGFR2?",
  "history": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "..." }
  ]
}
```

- **Respuesta recomendada (SSE):** `Content-Type: text/event-stream`
  - eventos `data: {"delta":"..."}` para texto incremental
  - evento opcional con metadatos: `data: {"meta": {"warning": "...", "domain": "...", "urgency": "..."}}`
  - evento opcional con fuentes: `data: {"sources":["Sección 6.3 ..."]}`
  - fin: `data: [DONE]`

### 6.2. Endpoint de salud (opcional)

- **Método:** `GET`
- **Ruta:** `/api/health`
- **Respuesta:** `200 OK` (JSON o texto simple). La UI lo usa solo como comprobación no bloqueante.

### 6.3. Compatibilidad contemplada

El cliente también tolera respuestas JSON no streaming (`{"message":"..."}` o `{"content":"..."}`) y NDJSON, para facilitar pruebas locales e iteraciones del backend.

---

## 7. Accesibilidad y calidad

Medidas aplicadas:
- Semántica HTML y etiquetas asociadas (`label`/`for`, headings, roles/ARIA).
- Navegación por teclado (skip link, foco visible, `Enter`/`Shift+Enter`, `Escape` para cerrar panel móvil).
- Mensajes de estado para lector de pantalla (`aria-live`).
- Contraste y estados visuales diferenciados (hover/focus/disabled/error).
- Soporte de `prefers-reduced-motion`.
- Diseño responsive sin pérdida de funcionalidad.

---

## 8. Consideraciones de seguridad y privacidad en la UI

- **Sin ejecución de HTML del modelo:** el contenido se escapa antes de renderizar.
- **Sin dependencias JS de terceros:** reduce superficie de suministro y facilita uso local.
- **Sin almacenamiento local de conversaciones:** el historial se mantiene en memoria de la página (se pierde al recargar).
- **Aviso sanitario visible:** minimiza riesgo de interpretación como consejo médico personalizado.
- **Preparado para backend local:** por defecto `API_BASE_URL` vacío (mismo origen), evitando exponer endpoints externos por accidente.

> Nota: la política CORS, autenticación/API key y rate limiting deben resolverse en el backend (FastAPI / capa de despliegue) cuando se exponga el servicio.

---

## 9. Limitaciones conocidas y próximos pasos recomendados

### Limitaciones actuales (intencionales por alcance)

- No existe `app.py` todavía: la UI está lista para integrarse, pero requiere backend para responder consultas reales.
- El renderizado Markdown es deliberadamente limitado (negrita, listas, párrafos, fuentes) para priorizar seguridad y simplicidad.
- No se muestran citas estructuradas por fragmento (IDs, score, metadatos Qdrant) porque el contrato final del backend aún no está fijado.
- No hay autenticación en frontend (debe gestionarse en backend/proxy).

### Próximos pasos recomendados (integración)

1. Crear `app.py` (FastAPI) y servir `web/` como estático (`/` o `/web`).
2. Implementar `POST /api/chat` con streaming SSE y lectura desde `llama-server`.
3. Incluir en la respuesta metadatos de fuentes recuperadas (sección, documento, score) para enriquecer la UI.
4. Conectar el Router Semántico ligero y devolver avisos de dominio/urgencia (`meta.warning`) para mostrarlos en la interfaz.
5. Validar con la batería de 15–20 consultas clínicas de control y ajustar `Top-K`/contexto según concurrencia real.
6. Añadir pruebas manuales de accesibilidad (teclado, lector de pantalla) y pruebas de integración end-to-end.

---

## 10. Resumen de archivos creados

| Archivo | Función | Decisión clave |
|---|---|---|
| `web/index.html` | Estructura de la interfaz | HTML semántico, accesible, preparado para streaming y uso clínico responsable. |
| `web/css/styles.css` | Estilos visuales y responsive | Sistema de tokens CSS, diseño sobrio clínico, accesibilidad y adaptación móvil. |
| `web/js/config.js` | Configuración de integración | Centraliza API/límites para conectar FastAPI sin tocar lógica. |
| `web/js/api.js` | Cliente de red/streaming | Soporta SSE/NDJSON/JSON/texto, timeout y cancelación con AbortController. |
| `web/js/app.js` | Lógica de UI y estado | Renderizado seguro, streaming en tiempo real, manejo de errores y UX robusta. |
| `web/DECISIONES_DISENO.md` | Documentación de diseño | Justifica decisiones técnicas y funcionales para mantenimiento/evaluación del proyecto. |
