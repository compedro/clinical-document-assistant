# Especificación Técnica: Preparación de Datos para Sistema RAG

**Proyecto:** Base de Conocimiento Clínica (Tumores de Vías Biliares / Colangiocarcinoma)  
**Estado actual:** Fase 1 completada (consolidación y estructuración de documentos en `Base_de_Conocimiento_Unificada.md`).

## 1. Arquitectura y Flujo de Ingesta (ETL)

El objetivo de esta fase ha sido transformar fuentes heterogéneas (guías clínicas ESMO, consensos médicos de 2026 y documentación para pacientes de ATUVIBI) en un único repositorio de conocimiento limpio, libre de redundancias y optimizado para recuperación semántica (*Retrieval-Augmented Generation*).

* **Extracción y limpieza:** Eliminación de ruido documental (encabezados, pies de página, numeraciones y saltos de línea rotos), verificando la legibilidad del texto nativo sin necesidad de OCR.
* **Consolidación:** Unificación en un archivo maestro (`Base_de_Conocimiento_Unificada.md`, ~100 páginas) bajo reglas estrictas de cero pérdida de datos granulares (cifras, fármacos, códigos CIE-11 y ensayos clínicos).
* **Resolución de contradicciones:** Priorización cronológica explícita ante divergencias entre fuentes (por ejemplo, actualizaciones terapéuticas entre la guía ESMO 2022 y el Consenso Internacional de 2026) y trazabilidad en línea mediante etiquetas `Fuentes: ...`.

## 2. Estándares del Documento Maestro (`.md`)

| Elemento | Especificación aplicada | Justificación técnica para RAG |
| :--- | :--- | :--- |
| **Jerarquía de encabezados** | Uso estricto de `#`, `##`, `###` y `####` (sin negritas ni signos de puntuación finales en títulos). | Permite la fragmentación estructural (*Header Splitting*) y la extracción limpia de rutas de metadatos. |
| **Autocontención semántica** | Sustitución de referencias cruzadas ambiguas (*"ver arriba"*) por nombres explícitos de procedimientos o fármacos. | Garantiza que cada fragmento recuperado sea comprensible de forma aislada sin depender de páginas adyacentes. |
| **Subdivisión de listas largas** | Desglose de bloques extensos (por ejemplo, la sección *9.2 Preguntas al doctor*) en subcategorías `####`. | Evita fragmentos sobredimensionados y mejora la precisión del cálculo de similitud (*cosine similarity*). |
| **Tablas de datos** | Mantenimiento en formato Markdown nativo respetando encabezados y filas completas. | Preserva la estructura tabular de pruebas diagnósticas y terapias dirigidas al indexar y recuperar *chunks*. |

## 3. Selección del Modelo de *Embeddings*

Dado que nuestro diseño requiere *chunks* de **`1.000` tokens** para albergar tablas clínicas densas (de entre 400 y 750 tokens) sin cortarlas, la ventana de contexto del modelo de *embeddings* constituye el criterio excluyente principal:

| Característica | `BAAI/bge-m3` (Open Source) | `intfloat/multilingual-e5-small` (Open Source) | `text-embedding-3-large` (OpenAI API) | `embed-multilingual-v3.0` (Cohere API) |
| :--- | :--- | :--- | :--- | :--- |
| **Ventana de contexto** | **8.192 tokens** | **512 tokens** | **8.191 tokens** | **512 tokens** |
| **Compatibilidad con nuestros *chunks* (1.000 tokens)** | Total | **Incompatible** (trunca la mitad) | Total | **Incompatible** (trunca la mitad) |
| **Dimensiones del vector** | 1.024 | 384 | Hasta 3.072 (ajustable) | 1.024 |
| **Búsqueda híbrida nativa** | **Sí** (densa + léxica + multi-vector) | No (solo densa) | No (requiere BM25 aparte) | No (requiere BM25 aparte) |
| **Prefijos obligatorios** | No requiere | Sí (`query:` / `passage:`) | No requiere | Sí (`input_type`) |
| **Coste y despliegue** | Gratis (local / ~2,27 GB RAM o VRAM) | Gratis (muy ligero / ~470 MB) | De pago por API (~$0.13 / 1M tokens) | De pago por API (~$0.10 / 1M tokens) |

### `BAAI/bge-m3` (Modelo seleccionado)

* **Soporte de contexto:** Admite hasta **8.192 tokens**, por lo que absorbe nuestras tablas de terapias dirigidas y pruebas diagnósticas enteras sin perder ni una fila.
* **Búsqueda híbrida integrada:** Genera en una sola pasada vectores densos (significado semántico) y dispersos (coincidencia léxica exacta de palabras), algo clave para localizar nombres de fármacos específicos (*ivosidenib*, *pemigatinib*) o mutaciones (`FGFR2`, `IDH1`).
* **Requisitos de hardware:** Pesa unos **2,27 GB**, por lo que podemos ejecutarlo en CPU sobre nuestros 36,5 GB de RAM sin consumir VRAM de la GPU.

### Alternativas descartadas

* **`intfloat/multilingual-e5-small`:** Al tener un límite máximo de 512 tokens, al pasarle fragmentos de 1.000 tokens **ignoraría silenciosamente toda la segunda mitad del texto**. Además, con solo 384 dimensiones comprime en exceso la información y tiende a confundir conceptos médicos parecidos (por ejemplo, mezclar efectos secundarios de distintos fármacos dentro de una misma tabla).
* **Alternativas por API (`text-embedding-3-large` vs. `embed-multilingual-v3.0`):** Descartadas por nuestra restricción de privacidad y despliegue local sin dependencias externas. En caso de optar por API externa en otro escenario, `text-embedding-3-large` de [OpenAI](https://developers.openai.com/api/docs/guides/embeddings) (8.191 tokens) superaría el límite de 512 tokens de [Cohere v3](https://docs.cohere.com/docs/cohere-embed).

## 4. Selección y Configuración de la Base de Datos Vectorial

### 4.1. Criterios de selección

Para el almacenamiento y consulta de los vectores generados a partir del corpus documental (~100 páginas, equivalentes a **80–120 *chunks***), la selección del motor de base de datos se ha regido por dos restricciones operativas estrictas:

* **Coste cero:** Uso exclusivo de software *open-source* sin costes de licencia ni suscripciones en la nube.
* **Ejecución en local sin privilegios:** Capacidad de instalación y ejecución completa en espacio de usuario (*user-space*), sin requerir permisos de administrador, contenedores Docker ni apertura de puertos de red bloqueados por políticas de seguridad.

### 4.2. Comparativa de alternativas evaluadas

| Criterio técnico | FAISS (En memoria RAM) | Qdrant (Local / Servidor) | ChromaDB (Embebida / Local) | PostgreSQL + `pgvector` |
| :--- | :--- | :--- | :--- | :--- |
| **Naturaleza** | Librería de búsqueda matemática (sin servidor). | Motor vectorial completo (Rust). | Base vectorial ligera (Python/SQLite). | Extensión sobre base de datos relacional. |
| **Búsqueda híbrida (`bge-m3`)** | **No nativa** (requiere montar BM25 aparte). | **Nativa** (soporta vectores densos + dispersos). | **Limitada** (enfocada en vectores densos). | **Sí** (combinando `pgvector` + `tsvector` SQL). |
| **Filtrado por metadatos (`H2`, `H3`)** | **Manual** (post-filtrado en Python). | **Nativo y ultrarrápido** (pre-filtrado). | **Nativo** (mediante cláusulas `where`). | **Nativo** (SQL estándar). |
| **Persistencia en disco** | Manual (`faiss.write_index` / `.pkl`). | Automática e incremental. | Automática (archivo SQLite local). | Automática (transaccional ACID). |
| **Velocidad con ~100 páginas** | **Instantánea** (< 2 ms). | Muy rápida (< 10 ms). | Rápida (< 15 ms). | Rápida (< 20 ms). |

#### Análisis de pros y contras

1. **FAISS en memoria RAM:** Aunque el índice de 80–120 *chunks* ocuparía menos de 2 MB en RAM con latencia mínima, **no soporta búsqueda híbrida nativa** (desaprovecharía los vectores dispersos de `BAAI/bge-m3`, obligando a programar un ensamblador manual con `rank_bm25`), realiza post-filtrado ineficiente de metadatos en Python y obliga a reconstruir todo el índice ante cada actualización.
2. **Qdrant (Opción seleccionada):** Ofrece compatibilidad total con `BAAI/bge-m3`, guardando en cada punto tanto el vector denso como el disperso (*sparse vector*) dentro del propio motor sin código extra. Además, funciona en **modo embebido desde Python** (`QdrantClient(path="./storage/qdrant_db")`) sin Docker durante el desarrollo y permite migrar a servidor en el futuro sin cambiar la lógica.
3. **ChromaDB:** Sencilla de instalar (`pip install chromadb`) y con buena persistencia automática, pero su soporte para vectores dispersos (búsqueda híbrida real) es inferior al de Qdrant y presenta bloqueos de escritura bajo concurrencia al apoyarse en SQLite.
4. **PostgreSQL + `pgvector`:** Útil cuando ya existe una base relacional en producción, pero exige configurar y mantener un servidor PostgreSQL completo y ajustar índices (`HNSW` o `IVFFlat`), lo que choca con nuestro despliegue ligero sin privilegios.

### 4.3. Arquitectura de persistencia adoptada

Seleccionamos **Qdrant en modo embebido (`qdrant-client`)** por ofrecer el mejor equilibrio entre portabilidad, búsqueda híbrida nativa, filtrado de metadatos y facilidad de despliegue sin privilegios:

* **Instalación aislada:** Se instala exclusivamente dentro del entorno virtual de Python del proyecto (`pip install qdrant-client`), alojado en el directorio del usuario.
* **Sin procesos en segundo plano:** La base de datos se ejecuta dentro del propio proceso de la aplicación Python, evitando levantar demonios o servicios del sistema operativo.
* **Almacenamiento portable:** Todos los vectores y sus metadatos asociados (jerarquía de encabezados, documento fuente, página y fragmento original) se persisten directamente en `./storage/qdrant_db`, permitiendo realizar copias de seguridad o migrar el sistema mediante una simple copia de archivos.

## 5. Hoja de Ruta de Implementación (Fase 2: 4 Tareas Técnicas)

### 5.1. Tarea 1: Despliegue del stack vectorial

* **Base de datos vectorial:** Instanciar **Qdrant en modo embebido** (`./storage/qdrant_db`), habilitando colecciones con soporte para vectores densos, vectores dispersos (léxicos) y pre-filtrado por metadatos.
* **Motor de *embeddings*:** Cargar **`BAAI/bge-m3`** (~2,27 GB) en CPU/RAM dentro del proceso Python (vía HuggingFace o FastEmbed), manteniendo la GPU libre para el LLM.

### 5.2. Tarea 2: *Pipeline* de *chunking* e inyección de metadatos

Implementar una estrategia de fragmentación en dos pasos sobre `Base_de_Conocimiento_Unificada.md`:

* **División primaria (`MarkdownHeaderTextSplitter`):** Cortar por niveles `#` a `####`, inyectando automáticamente la jerarquía temática en los metadatos de cada bloque (por ejemplo, `{"H2": "6. Terapias sistémicas", "H3": "6.3 Terapias dirigidas"}`).
* **División secundaria (`MarkdownTextSplitter`):**
  * **`chunk_size`:** `1.000` tokens (dimensionado para mantener íntegras las tablas de *3.2 Pruebas diagnósticas* y *6.3 Terapias dirigidas*, de 400–750 tokens).
  * **`chunk_overlap`:** `150` tokens (15 %) para preservar la continuidad semántica en los bordes.

### 5.3. Tarea 3: Configuración del motor de recuperación (*Retrieval*)

* **Búsqueda híbrida (*Hybrid Search*):** Combinar similitud semántica (vectores densos) con coincidencia exacta de términos (vectores dispersos) para garantizar precisión en siglas médicas (`IDH1`, `FGFR2`, `CIE-11`) y principios activos (*ivosidenib*, *T-DXd*).
* **Parámetro `Top-K`:** Recuperar por defecto los **`5` fragmentos (`k=5`)** más relevantes por consulta *(validando en la fase de pruebas si conviene ajustar a `Top-K = 3` bajo concurrencia de 4 hilos para respetar el margen de 2.048 tokens por usuario en `llama-server`)*.
* **Reranking (opcional recomendado):** Incorporar un modelo reordenador (por ejemplo, `BAAI/bge-reranker-v2-m3`) para priorizar los fragmentos más exactos antes de enviarlos al LLM.

### 5.4. Tarea 4: Diseño del *System Prompt* y evaluación QA

* **Control de alucinaciones (*Closed-Book QA*):** Configurar el *System Prompt* del asistente para responder exclusivamente a partir de los fragmentos recuperados, obligando a declarar *"No dispongo de esa información en la documentación"* ante consultas fuera de alcance y a citar la etiqueta `Fuentes: ...` correspondiente.
* **Batería de pruebas:** Validar el sistema con **15–20 consultas clínicas de control** (incluyendo preguntas sobre tablas densas y preguntas trampa sin respuesta en el documento) antes del paso a producción.