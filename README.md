# Asistente documental clínico — TFG

Proyecto de fin de grado con vocación de aplicación real en una asociación del ámbito sanitario: un asistente que responde preguntas **exclusivamente desde la documentación interna** sobre colangiocarcinoma y tumores de vías biliares y, en paralelo, recoge datos minimizados para estadísticas de consultas.

Hemos desplegado un **entorno de inferencia local** en espacio de usuario basado en el servidor **`llama-server`** (`llama.cpp`), ejecutando el **modelo pequeño de lenguaje (SLM) de pesos abiertos `Qwen3-8B` cuantizado en formato GGUF (`Q4_K_M`)** mediante aceleración por hardware **CUDA** en una GPU de 8 GB de VRAM, integrado con un **backend en Python/FastAPI**, *embeddings* híbridos **`BAAI/bge-m3`** y persistencia en **Qdrant embebido** sobre CPU/RAM.

> **Estado actual:** prototipo RAG híbrido modular validado en consola (`BAAI/bge-m3` en CPU + Qdrant embebido + `llama-server` con `Qwen3-8B` y túnel HTTPS) y guía de despliegue publicada en `docs/`. Pendiente de integración en el backend FastAPI (`app.py`), Router Semántico, interfaz web y batería final de pruebas clínicas.

---

## Alcance de este repositorio

Este repositorio público contiene la documentación técnica, la hoja de ruta, el registro de decisiones de arquitectura y el material que se decida publicar para el TFG.

**No forma parte de este repositorio:**

- El corpus documental real de la asociación (cuando esté sujeto a confidencialidad o restricciones de redistribución).
- Datos de pacientes o cualquier identificador personal.
- Pesos de modelos (`.gguf`), binarios ejecutables (`llama-server.exe` y DLLs de CUDA) ni índices vectoriales generados (`storage/qdrant_db/`).

---

## Objetivo del proyecto

Construir un sistema que:

1. Responda a pacientes con **trazabilidad clínica**: documento, versión, sección/página y abstención segura (*Closed-Book QA*) cuando la respuesta no consta en la documentación.
2. Respete la **jerarquía de fuentes** y la vigencia temporal (por ejemplo, priorizando el Consenso Internacional de 2026 frente a guías previas de 2022).
3. Capture para estadísticas solo `provincia`, `sexo`, `edad` (por tramos), `antecedentes clínicos` y `motivo de consulta`, sin identificadores directos ni municipio (RGPD Art. 9).
4. Separe claramente **información documental** de **consejo médico**: no diagnosticar, no prescribir y derivar urgencias.

Volumen consolidado del corpus actual: **~100 páginas** (`Base_de_Conocimiento_Unificada.md`, equivalente a 80–120 *chunks*), con actualizaciones mensuales.

---

## Arquitectura definitiva (Entorno Local)

El sistema está diseñado para ejecutarse en **Windows 11 Education sin privilegios de administrador** (instalación íntegra en espacio de usuario) sobre una estación con **Intel Core Ultra 7 265 (20 núcleos)**, **36,5 GB de RAM libre** y **NVIDIA RTX A1000 (8 GB de VRAM)**:

* **Capa GPU (RTX A1000 - 8 GB VRAM):**
  * **Motor e inferencia:** `llama-server.exe` (`llama.cpp`) cargando el modelo íntegramente en GPU (`-ngl 99 -fa --parallel 4 -c 8192`).
  * **Modelo generativo:** `Qwen3-8B` cuantizado en `Q4_K_M` (~5 GB en GGUF), seleccionado por su baja tasa de alucinaciones (4,8 % en Vectara) y por dejar ~2,5 GB libres para la *KV Cache* de hasta 3–4 consultas concurrentes (10–15 tokens/s).
* **Capa CPU y RAM (20 núcleos / 36,5 GB RAM):**
  * **Embeddings híbridos:** `BAAI/bge-m3` (~2,27 GB en RAM), que genera en una sola pasada vectores densos y dispersos (léxicos) soportando ventanas de hasta 8.192 tokens.
  * **Base vectorial:** **Qdrant en modo embebido** (`qdrant-client`, persistido en `./storage/qdrant_db`), sin contenedores Docker ni procesos externos.
  * **Chunking en dos pasos:** división estructural por encabezados `#` a `####` (`MarkdownHeaderTextSplitter`) seguida de bloques de `1.000` tokens con `150` tokens de solapamiento (`MarkdownTextSplitter`), recuperando los `Top-K = 5` fragmentos más relevantes.
  * **Backend e interfaz:** servidor **Python + FastAPI** (`app.py`) con *streaming* hacia una interfaz ligera en **HTML/JS puro**, acompañado del script de ingesta mensual (`actualizar_docs.py`) y un **Router Semántico ligero en CPU** para filtrado previo de dominio/urgencias y captura estadística minimizada.

---

## Documentación técnica (`docs/`)

1. [`docs/01-guia-modelos-locales.md`](docs/01-guia-modelos-locales.md) — Fundamentos de SLM, MoE, cuantización GGUF, cálculo de VRAM y stack local.
2. [`docs/02-arquitectura-e-inferencia.md`](docs/02-arquitectura-e-inferencia.md) — Comparativa de servidores (`KoboldCpp`, `Ollama`, `llama-server`) y diseño de concurrencia en 8 GB de VRAM.
3. [`docs/03-preparacion-datos-rag.md`](docs/03-preparacion-datos-rag.md) — Pipeline ETL, consolidación en Markdown, selección de `BAAI/bge-m3` y Qdrant embebido.
4. [`docs/04-seleccion-modelo-qwen3-8b.md`](docs/04-seleccion-modelo-qwen3-8b.md) — Evaluación comparativa de SLMs y justificación clínica/técnica de `Qwen3-8B`.
5. [`docs/Router semántico vs Rag híbrido - Comparativa.pdf`](docs/Router%20sem%C3%A1ntico%20vs%20Rag%20h%C3%ADbrido%20-%20Comparativa.pdf) — Informe de investigación previo sobre *Router Semántico*, privacidad RGPD y evaluación de *GraphRAG*.
6. [`docs/Guía_Operativa_Despliegue_desde_Cero.md`](docs/Gu%C3%ADa_Operativa_Despliegue_desde_Cero.md) — Guía paso a paso para replicar el despliegue desde cero en Windows 11 sin privilegios hasta el prototipo validado en consola (incluye `test_bge_m3.py`, `ingest.py` y `retriever.py`).

---

## Decisiones arquitectónicas tomadas hasta ahora

| Decisión | Estado | Motivo |
| --- | --- | --- |
| Descartar *fine-tuning* para inyectar conocimiento | Cerrada | No garantiza fidelidad ni citas; cada cambio obligaría a reentrenar. |
| Descartar inyección directa de todo el contexto | Cerrada | Alto coste, latencia y *lost in the middle*; inviable en 8 GB de VRAM. |
| Descartar *GraphRAG* como arquitectura base | Cerrada | Complejidad innecesaria y dilución de matices clínicos. |
| *GraphRAG* como **ruta** del *router semántico* (`RAG Híbrido` ↔ *GraphRAG*) | **Pospuesta (Línea futura)** | Tras unificar el corpus en un único documento maestro de ~100 páginas (80–120 *chunks*), el RAG híbrido con `BAAI/bge-m3` cubre la recuperación sin asumir el coste de mantener un grafo paralelo en 8 GB de VRAM. |
| Router Semántico ligero en capa de entrada | Cerrada | Clasificación rápida en CPU para filtrar consultas fuera de dominio, derivar urgencias y registrar estadísticas anonimizadas (RGPD Art. 9). |
| RAG híbrido (`BAAI/bge-m3` + Qdrant embebido) | Cerrada | Búsqueda híbrida nativa (densa + dispersa) compatible con *chunks* de 1.000 tokens, sin truncado ni servidores externos. Descartados `e5-small` (512 tokens), FAISS y ChromaDB. |
| Metadatos obligatorios por fragmento | Cerrada | Jerarquía temática (`H1–H4`), documento fuente, página y fragmento original. |
| Despliegue local *on-premise* (Enfoque B) | Cerrada | Estación de trabajo en Windows 11 Education sin permisos de administrador (`llama-server.exe` + Python/FastAPI). Descartados `KoboldCpp` y `Ollama + AnythingLLM`. |
| Modelo generativo `Qwen3-8B` (`Q4_K_M`) | Cerrada | 4,8 % de tasa de alucinación en Vectara, ~5 GB en GGUF y margen óptimo para `--parallel 4 -c 8192` en RTX A1000. |

Las decisiones se registran aquí de forma resumida. El análisis técnico detallado se recoge en los documentos de `docs/`.

---

## Hoja de ruta de estudio y desarrollo

El orden no es arbitrario: en RAG clínico el techo de precisión lo ponen los datos y la recuperación, no el LLM ni el *prompt*.

| Bloque | Estado | Contenido |
| --- | --- | --- |
| 0. Anatomía del sistema | ✅ Completado | Flujo *offline* de ingesta vs. flujo *online* de consulta. |
| 1. Ingesta, jerarquía y *chunking* | ✅ Completado | Consolidación en `Base_de_Conocimiento_Unificada.md` (~100 pág.), jerarquía `H1–H4` y *chunks* de 1.000/150 tokens. |
| 2. Búsqueda híbrida + *reranking* | 🔄 Prototipo validado | `BAAI/bge-m3` + Qdrant embebido validados en consola (84 *chunks*, RRF `Top-K = 5`); pendiente integración en `app.py`, ajuste de `Top-K` bajo concurrencia y valoración de *reranker* (`bge-reranker-v2-m3`). |
| 3. Generación y control | 🔄 Diseño cerrado | `llama-server.exe` + `Qwen3-8B` (`Q4_K_M`) + *Closed-Book QA*; pendiente implementación de `app.py`, Router Semántico ligero y frontend. |
| 4. Evaluación cuantitativa | ⏳ Pendiente | Batería de 15–20 consultas clínicas de control (tablas densas y preguntas trampa sin respuesta). |

---

## Bitácora de avances

Registro cronológico de pasos. Cada entrada indica **qué se decidió**, **por qué** y **qué queda abierto**.

### Paso 1 — Encuadre del problema

- Definido el dominio: asociación del ámbito sanitario, gestión de consultas de pacientes.
- Identificados los dos productos simultáneos: respuesta documental + estadísticas.
- Estimado el corpus inicial en ~1.000 páginas con formatos PDF y `.docx`.

### Paso 2 — Evaluación de enfoques

- Comparadas cuatro arquitecturas generales: inyección directa, RAG estándar, RAG agéntico y *GraphRAG*.
- Descartado el *fine-tuning* como mecanismo de conocimiento.
- Justificada la elección de RAG híbrido con *reranking* para el volumen estimado.

### Paso 3 — Requisitos y riesgos críticos

- Fijada la jerarquía documental por tipo, vigencia y versión.
- Definida la política de minimización: solo provincia, sexo, edad, antecedentes y motivo; sin municipio ni identificadores.
- Marcadas las dos líneas rojas: frontera con consejo médico y tratamiento de datos de salud.

### Paso 4 — Opciones de implantación

- Formulados los enfoques A (cloud UE con retención cero), B (local/*on-premise*) y C (híbrido con sanitización local).
- **Queda abierto:** coste objetivo, modelo de despliegue y contrato DPA/retención cero.

### Paso 5 — Estado del arte

- Revisadas plataformas sanitarias, RAG *open-source* genérico, repositorios médicos y modelos especializados.
- Concluido el valor diferencial: ingesta curada con jerarquía de vigencia + captura estadística minimizada + evaluación de fidelidad clínica.

### Paso 6 — Hoja de ruta de estudio y Bloque 0

- Ordenado el estudio por impacto real: datos → recuperación → generación → evaluación.
- Completado el Bloque 0 con los tres principios rectores: separación *offline/online*, *garbage in, garbage out* y evaluación desacoplada.

### Paso 7 — Separación del repositorio público

- Creado el repositorio público `clinical-document-assistant`.
- Retirados del README los enlaces a documentos internos que no forman parte del repositorio.
- Establecido que el corpus real y la documentación completa del TFG no se publican.

### Paso 8 — Router Semántico y *GraphRAG* como ruta

- Añadido el informe técnico *Router semántico vs Rag híbrido - Comparativa.pdf*.
- Propuesta: un **Router Semántico** en la capa de entrada que enrute cada consulta —consultas puntuales/literales a RAG Híbrido, consultas relacionales/transversales a *GraphRAG*.
- Consecuencia: la decisión de *GraphRAG* como arquitectura base se mantiene, pero se matiza: ahora se evalúa como **ruta** especializada, activando su coste solo cuando la consulta lo requiere.

### Paso 9 — Consolidación del corpus y diseño del pipeline RAG

- Completada la Fase 1 de preparación de datos: unificación de guías clínicas (ESMO 2022, Consenso 2026) y materiales para pacientes (ATUVIBI) en `Base_de_Conocimiento_Unificada.md` (~100 páginas, ~80–120 *chunks*), resolviendo contradicciones cronológicas.
- Seleccionado **`BAAI/bge-m3`** frente a `intfloat/multilingual-e5-small` (limitado a 512 tokens) para soportar *chunks* de 1.000 tokens sin truncar tablas clínicas.
- Seleccionado **Qdrant en modo embebido** frente a FAISS y ChromaDB por su soporte nativo de búsqueda híbrida (densa + dispersa) y ejecución sin privilegios.

### Paso 10 — Cierre de infraestructura local sin privilegios

- Seleccionado el **Enfoque B (despliegue local *on-premise*)** en Windows 11 Education sin permisos de administrador (20 núcleos CPU, 36,5 GB RAM, NVIDIA RTX A1000 8 GB VRAM).
- Elegida la arquitectura **`llama-server.exe` + Python/FastAPI + HTML/JS puro**, descartando `KoboldCpp` y `Ollama + AnythingLLM Desktop`.
- Acotado el reparto de carga: LLM en GPU (`-ngl 99 -fa --parallel 4 -c 8192`) y *embeddings* + Qdrant + FastAPI en CPU/RAM.

### Paso 11 — Selección de `Qwen3-8B` y acotación de *GraphRAG* como línea futura

- Seleccionado **`Qwen3-8B` (`Q4_K_M`, ~5 GB)** frente a `Gemma-2-9b-it`, `Llama-3.1-8B-Instruct`, `Qwen 3.5 9B`, `Granite 4.2 8B` y `MedGemma 1.5 4B`, priorizando su tasa de alucinación del 4,8 % en Vectara y su margen de VRAM para concurrencia.
- Revisado el alcance del *Router Semántico*: se mantiene su función ligera en CPU (filtrado de dominio, urgencias y estadísticas minimizadas RGPD Art. 9), pero se pospone **GraphRAG** como línea futura al haberse consolidado el corpus en ~100 páginas estructuradas.

### Paso 12 — Validación de `llama-server` en hardware real y prueba de acceso remoto

- Validada la ejecución local de `llama-server.exe` (`llama.cpp` con CUDA 12.4) cargando `Qwen3-8B` (`Q4_K_M`) íntegramente en la GPU NVIDIA RTX A1000 (`-ngl 99 -c 8192`), restringido a `127.0.0.1:8080` y protegido con `--api-key`, registrando ~5,8 GB de VRAM ocupados y ~32,17 tokens/s en prueba unitaria.
- Verificada la conectividad externa desde la red restringida del instituto mediante **Microsoft Dev Tunnels** (`devtunnel.exe`, autenticado con GitHub sobre HTTPS/puerto 443), tras descartar la exposición directa en LAN, Cloudflare Quick Tunnel, túnel SSH inverso, LocalTunnel, ngrok y máquina virtual por bloqueos de firewall/DPI, falta de permisos de administrador o intervención del antivirus.
- **Queda abierto:** documentar el despliegue completo cuando el túnel apunte al backend **Python/FastAPI (`app.py`)** manteniendo `llama-server` solo en bucle local, validar el consumo de VRAM con los flags de concurrencia (`-fa --parallel 4`) y ajustar la gestión del modo *thinking* (`<think>`) en el flujo RAG.

### Paso 13 — Validación del prototipo RAG híbrido local (`BAAI/bge-m3` + Qdrant embebido + `llama-server`)

- Implementado y validado el entorno Python en espacio de usuario (`.venv` con `qdrant-client`, `FlagEmbedding`, `langchain-text-splitters` y `httpx`), verificando la carga de `BAAI/bge-m3` exclusivamente en CPU/RAM (`device="cpu"`, `use_fp16=False`) con **0,00 MB de VRAM** ocupados en la GPU.
- Ejecutado el prototipo de ingesta (`src/ingest.py`) sobre `Base_de_Conocimiento_Unificada.md` en Qdrant embebido (`qdrant_storage`, colección híbrida `documentos_md` con vectores densos de 1.024 dimensiones y dispersos), generando **84 *chunks*** dentro del rango esperado (~80–120).
- Validado el arranque de `llama-server.exe` con los *flags* definitivos de concurrencia (`-ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0` en `127.0.0.1:8080`), ocupando **7.221 MiB (~7,05 GB) de VRAM** en la RTX A1000 (967 MiB libres) con 4 *slots* de `2.048` tokens (`n_ctx_slot = 2048`).
- Comprobado el flujo *end-to-end* mediante búsqueda híbrida RRF (`Top-K = 5`) en `src/retriever.py`, obteniendo respuestas fieles con cita de sección en consultas clínicas (fármacos dirigidos `IDH1`/`FGFR2` y sintomatología de obstrucción biliar) y abstención estricta (*"No dispongo de esa información en la documentación."*) en preguntas trampa fuera de dominio.
- **Queda abierto:** integrar la lógica en el backend **FastAPI (`app.py`)** cargando los modelos una sola vez en memoria, alinear la segmentación de cuatro niveles (`H1–H4`) y el `MarkdownTextSplitter` definitivo, incorporar el Router Semántico ligero en CPU con registro RGPD Art. 9, ajustar `Top-K` (o los *slots* de contexto) para no desbordar `n_ctx_slot = 2048` bajo concurrencia, y documentar el despliegue completo en `docs/`.

### Paso 14 — Documentación operativa para replicación en otros equipos

- Publicada en `docs/` la **Guía Operativa de Despliegue desde Cero** para equipos Windows 11 sin privilegios de administrador con GPU de 8 GB de VRAM.
- Incorporados en la guía los scripts funcionales del prototipo (`src/test_bge_m3.py`, `src/ingest.py` y `src/retriever.py`) e instrucciones para solicitar `Base_de_Conocimiento_Unificada.md` por canal privado sin exponer el corpus en el repositorio público.
- **Queda abierto:** integrar el flujo en `app.py` (FastAPI) con Router Semántico y registro RGPD Art. 9, y actualizar la guía cuando el túnel apunte al servidor web definitivo.

---

## Cómo mantener este README

- No borrar entradas de la bitácora: el TFG también se defiende con el proceso.
- Cada sesión nueva añade una entrada corta con el formato `Paso N — Título`.
- Cuando se cierre una decisión abierta, moverla en la tabla de "Abierta" a "Cerrada" y añadir el motivo en la bitácora.
- No incluir en este repositorio datos de pacientes, documentos privados ni identificadores personales.

---

## Próximo hito

Implementar el flujo completo sobre Python/FastAPI y `llama-server.exe`:
1. Script de ingesta `actualizar_docs.py` (fragmentación en dos pasos de `Base_de_Conocimiento_Unificada.md` e indexación en Qdrant embebido con `BAAI/bge-m3`).
2. Lanzador de `llama-server.exe` con `Qwen3-8B` (`Q4_K_M`) y backend `app.py` con *streaming*, *System Prompt* de *Closed-Book QA* y registro estadístico minimizado.
3. Validación con la batería de **15–20 consultas clínicas de control** antes del despliegue definitivo.
