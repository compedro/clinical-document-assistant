# Selección de Motor y Servidor de Inferencia para Entornos Locales

Para ejecutar inteligencia artificial en nuestro propio equipo sin depender de conexión a internet ni de servicios externos, necesitamos articular con precisión tanto las capas de software como los recursos físicos disponibles. En este documento estructuramos los criterios técnicos que guían nuestra selección de motor, servidor de inferencia y arquitectura de Generación Aumentada por Recuperación (RAG), partiendo de nuestras restricciones reales de hardware y permisos hasta llegar a la arquitectura definitiva elegida —**`llama-server` junto con Python y FastAPI**—, sus límites de concurrencia y su estrategia de despliegue.

## 1. Especificaciones de Nuestro Entorno y Restricciones Operativas

Antes de evaluar cualquier herramienta, partimos de las capacidades y limitaciones concretas de la estación de trabajo donde realizaremos el despliegue. Contamos con un procesador **Intel Core Ultra 7 265 (20 núcleos)** y **36,5 GB de memoria RAM libre**, acompañados por una tarjeta gráfica **NVIDIA RTX A1000 con 8 GB de VRAM**.

A nivel de sistema operativo, trabajamos sobre **Windows 11 Education sin privilegios de administrador**. Esta restricción condiciona por completo nuestra selección de software: descartamos instaladores que exijan elevación de permisos o servicios globales del sistema, y priorizamos ejecutables portátiles, archivos comprimidos en formato ZIP o instalaciones en el espacio de usuario (como `%LOCALAPPDATA%` o carpetas personales). Al mismo tiempo, los **8 GB de VRAM** de la RTX A1000 nos obligan a planificar con rigor qué procesos residen en la GPU y cuáles delegamos a nuestra CPU y memoria RAM.

## 2. Cómo Estructuramos la Inferencia Local en Cuatro Capas

Para evitar confusiones entre formatos de archivo, motores matemáticos e interfaces de usuario, dividimos nuestro *stack* de software local en cuatro niveles progresivos, desde la capa más cercana al hardware hasta la aplicación con la que interactuamos:

1. **El Modelo (el cerebro):** Es el archivo que descargamos (por ejemplo, en formato `.gguf`) y que almacena los pesos matemáticos entrenados, como ocurre en las familias Qwen, Llama o Gemma. Por sí solo no ejecuta ninguna acción; constituye únicamente un archivo de datos.
2. **El Motor de Inferencia (el músculo):** Es el software de bajo nivel, como **`llama.cpp`**, encargado de leer el archivo del modelo y ejecutar los cálculos matemáticos en nuestro procesador o tarjeta gráfica para generar texto.
3. **El Servidor de Inferencia (el puente):** Son programas como **Ollama** o **`llama-server`**, que envuelven al motor y levantan una interfaz de programación local (API) para que otras aplicaciones puedan enviarle textos y recibir respuestas de forma cómoda.
4. **La Interfaz y el RAG (la cara y la memoria):** Es la ventana visual donde mantenemos la conversación —como una interfaz web propia en HTML/JS, *Open WebUI* o la interfaz integrada de **KoboldCpp**— y donde integramos el sistema **RAG**, encargado de buscar fragmentos relevantes en nuestros propios documentos para entregarlos de forma controlada al servidor junto con nuestra consulta.

En conjunto, el flujo operativo sigue una secuencia directa: escribimos la petición en la **interfaz**, el componente **RAG** localiza la información pertinente en nuestra base documental, el **servidor** organiza la solicitud y el **motor** utiliza el **modelo** para calcular la respuesta en nuestra tarjeta gráfica.

## 3. Requisitos de un Flujo RAG y Comparativa de Servidores

Al implementar un sistema RAG completo en local, debemos resolver **dos tareas de inteligencia artificial diferenciadas** que compiten por nuestros recursos de hardware:

* **Generación de texto (LLM):** Consiste en redactar la respuesta final tras leer y sintetizar los fragmentos recuperados de nuestros documentos.
* **Cálculo de *embeddings*:** Consiste en transformar tanto nuestros documentos como la pregunta del usuario en vectores numéricos para identificar qué fragmentos guardan relación semántica con la consulta.

Esta doble exigencia marca la primera gran frontera entre las herramientas disponibles. **KoboldCpp** ofrece un rendimiento excelente para la generación de texto, pero **no soporta de forma nativa ni robusta el cálculo de *embeddings*** mediante el estándar de API (`/v1/embeddings`). Si optáramos por KoboldCpp, nos veríamos obligados a levantar un proceso adicional independiente para la búsqueda vectorial, añadiendo complejidad innecesaria en un entorno sin permisos de administrador. Por el contrario, tanto **`llama-server`** como **Ollama (en su versión portátil)** sí nos permiten gestionar ambos procesos.

Para tomar una decisión fundamentada, contrastamos las tres alternativas en función de su soporte para *embeddings*, su gestión de nuestros 8 GB de VRAM, su facilidad de despliegue sin privilegios y su consumo en reposo:

|Característica|KoboldCpp|`llama-server` (`llama.cpp`)|Ollama Portátil (ZIP)|
|-|-|-|-|
|**Soporte Embeddings (`/v1/embeddings`)**|**Muy limitado / No nativo.** Requiere soluciones externas.|**Nativo**, aunque requiere levantar una segunda instancia si se sirve vía API en otro puerto.|**Nativo e integrado.** Un solo puerto sirve tanto el LLM como los *embeddings*.|
|**Gestión de los 8 GB de VRAM**|Estática. El modelo ocupa siempre su espacio fijo en la GPU.|Si cargamos LLM y *embeddings* a la vez en GPU, debemos calcular que su suma sea inferior a 8 GB.|**Dinámica.** Descarga un modelo de la VRAM y carga el otro automáticamente según la petición entrante.|
|**Despliegue en Windows sin Admin**|**Trivial.** Un único archivo `.exe`.|**Sencillo.** Descomprimir el ZIP + DLLs de CUDA en una carpeta de usuario.|**Medio.** Descomprimir ZIP y configurar variables de entorno (`OLLAMA_MODELS`, `OLLAMA_HOST`).|
|**Consumo de recursos en reposo**|Muy bajo.|**Mínimo** (el más ligero de los tres).|Medio (mantiene un demonio en segundo plano gestionando los modelos).|
|**Descarga de modelos**|Manual (archivos `.gguf` desde Hugging Face).|Manual (archivos `.gguf` desde Hugging Face).|**Automática** (`ollama pull`), aunque gestiona sus propios manifiestos y formatos.|

## 4. Cómo Resuelven el Flujo RAG en Nuestra RTX A1000 (8 GB)

Más allá de las especificaciones generales, la diferencia crítica entre **`llama-server`** y **Ollama Portátil** radica en cómo gestionan la convivencia entre el modelo generativo y el modelo de *embeddings* cuando nuestra tarjeta gráfica dispone de solo 8 GB de VRAM.

### Con `llama-server`: control total y máximo rendimiento

Dado que `llama-server` carga un único modelo por proceso, podemos desplegar un sistema RAG completo sin saturar la memoria de vídeo separando la carga entre GPU y CPU/RAM:

1. **Proceso 1 en GPU (Puerto 8080):** Ejecutamos exclusivamente el modelo de lenguaje principal (**`Qwen3-8B`** cuantizado en `Q4_K_M`, ~5 GB en GGUF), reservando el resto de la VRAM para la caché de contexto y la concurrencia.
2. **Capa de *embeddings* en CPU/RAM:** Ejecutamos el modelo de *embeddings* (`BAAI/bge-m3`, ~2,27 GB en RAM) directamente desde nuestra aplicación Python sobre los 20 núcleos del procesador —o mediante una segunda instancia con `-ngl 0`—, sin restar ni un megabyte de VRAM al modelo generativo.

### Con Ollama Portátil: comodidad en un solo puerto

Ollama simplifica la configuración de red porque nuestra aplicación cliente apunta siempre a un único puerto (`11434`). Cuando el sistema RAG solicita un *embedding*, Ollama lo procesa, y cuando solicita redactar la respuesta, carga el LLM en la RTX A1000.

El inconveniente en nuestro escenario aparece ante ráfagas rápidas que alternan *embeddings* y generación de texto: si ambos modelos intentan utilizar la GPU sin caber simultáneamente en los 8 GB de VRAM, **Ollama perderá entre 1 y 2 segundos descargando y recargando modelos de forma constante** en la tarjeta gráfica.

## 5. Evaluación de Arquitecturas y Decisión Final: Opción A (`llama-server` + Python/FastAPI)

Para aprovechar nuestra CPU de 20 núcleos y nuestros 36,5 GB de RAM sin permisos de administrador, evaluamos dos vías principales de implementación sobre Windows 11 Education:

* **Opción A (`llama-server` + Python con FastAPI):** Combina `llama-server.exe` en GPU para la generación de texto con un *backend* propio en Python encargado de los *embeddings*, la base vectorial, el enrutado ligero y la interfaz web hacia usuarios externos.
* **Opción B (Ollama Portátil + AnythingLLM Desktop):** Prioriza una interfaz visual preempaquetada (*AnythingLLM Desktop*, instalado en `%LOCALAPPDATA%`) junto con Ollama como motor y una API REST integrada con *API Keys*.

Tras analizar las necesidades reales de nuestro proyecto, **nos decantamos claramente por la Opción A (`llama-server` + Python/FastAPI)**. Al requerir control total sobre el proceso de recuperación clínica y trabajar con un corpus compacto y curado (**alrededor de 100 páginas consolidadas con actualizaciones mensuales**), esta vía nos ofrece una arquitectura mucho más limpia, ligera y predecible.

Por el contrario, *AnythingLLM Desktop* es una aplicación Electron pesada que instala servicios en segundo plano, Node.js interno y bases de datos embebidas en rutas de usuario que pueden entrar en conflicto con políticas restrictivas de Windows 11 Education, además de introducir una complejidad pensada para múltiples espacios de trabajo y cientos de documentos dinámicos que nuestro caso de uso no necesita. Al estar orientada a **consultas humanas externas**, la Opción A con `llama-server` nos permite gestionar con mucha mayor precisión y estabilidad la cola de peticiones simultáneas sobre los 8 GB de nuestra RTX A1000.

## 6. Capacidad de Concurrencia en la RTX A1000 (8 GB)

Al abrir el servicio a usuarios externos, el cuello de botella en concurrencia no reside en nuestra CPU (los 20 núcleos disponen de margen amplio) ni en la memoria RAM, sino en el **ancho de banda de memoria y los 8 GB de VRAM** de la RTX A1000.

Con **`Qwen3-8B` cuantizado en `Q4_K_M`**, los pesos ocupan aproximadamente **5 GB de VRAM**, lo que nos deja alrededor de **2,5 a 3 GB libres para la caché KV** (la memoria de trabajo donde se almacenan las conversaciones activas y los fragmentos recuperados) tras descontar la sobrecarga del motor. Este margen determina tres regímenes reales de comportamiento según la carga simultánea:

|Nivel de concurrencia|Comportamiento y configuración|Velocidad y latencia esperada|
|-|-|-|
|**1 a 2 usuarios simultáneos (Fluidez total)**|Cada usuario dispone de una ventana de contexto de `4096` tokens sin degradación.|Respuesta casi instantánea, entre **25 y 40 tokens/segundo**.|
|**3 a 4 usuarios simultáneos (Punto dulce máximo)**|Configurando `--parallel 4 -c 8192` (`2048` tokens por usuario; válido para fragmentos compactos o reduciendo `Top-K` bajo alta concurrencia), la GPU procesa las 4 respuestas a la vez.|La velocidad desciende a **10–15 tokens/segundo** por usuario, totalmente aceptable para lectura humana.|
|**5 o más usuarios simultáneos (Saturación y cola)**|Si llegan 6 o 10 peticiones en el mismo segundo, `llama-server` no se cae, sino que encola las solicitudes excedentes.|El 5.º usuario esperará **10–15 segundos** antes de ver texto. Con 15–20 peticiones concurrentes, la espera supera los 45–60 segundos y puede provocar errores de *timeout* en el navegador del cliente.|

Conviene precisar que por usuarios **"simultáneos"** entendemos personas que pulsan «Enviar» exactamente en el mismo segundo. En un entorno real donde los usuarios dedican tiempo a leer las respuestas, un sistema configurado con **4 hilos paralelos** da servicio fluido a un grupo de **15 a 25 personas** trabajando de forma normal.
En la fase de pruebas se validará si conviene mantener `Top-K = 3` (apoyado en el *reranker*) o ampliar `-c` según el consumo real de VRAM con `Qwen3-8B`.

## 7. Estrategia Óptima de Reparto e Implementación (Opción A)

Para exprimir al máximo nuestro equipo sin privilegios de administrador y mantener el sistema ágil ante consultas externas, estructuramos el diseño definitivo de la **Opción A** repartiendo cada componente entre la GPU y la dupla CPU/RAM:

### Capa GPU (NVIDIA RTX A1000 — 8 GB de VRAM)

* **Modelo y motor generativo:** Ejecutamos `llama-server.exe` cargando **`Qwen3-8B` en formato GGUF (`Q4_K_M`, ~5 GB)** íntegramente en la GPU (`-ngl 99`) con ***Flash Attention* (`-fa`)** activado para optimizar el uso de memoria en la atención.
* **Control de concurrencia:** Añadimos los argumentos **`--parallel 4 -c 8192`** para atender hasta 4 consultas en paralelo de forma estable sin desbordar los 8 GB de VRAM.

#### Guía de Instalación y Despliegue: `llama-server` + `Qwen3-8B`

1. **Descarga de `llama-server`:**
   1. Accede a los [Releases oficiales de llama.cpp en GitHub](https://github.com/ggml-org/llama.cpp/releases).
   2. Descarga el paquete comprimido para Windows acorde a tu hardware (para nuestra NVIDIA RTX A1000, la compilación con soporte CUDA como `win-cuda-12.4-x64`, o bien `win-cpu-x64` / `win-vulkan` según el equipo de pruebas).
   3. Descomprime el contenido dentro de la carpeta del proyecto (por ejemplo, `TU_RUTA\Proyecto\llama-bin\`).

2. **Descarga del modelo `Qwen3-8B`:**
   1. Descarga el archivo **`Qwen3-8B-Q4_K_M.gguf`** desde el [repositorio oficial de Qwen3-8B-GGUF en Hugging Face](https://huggingface.co/Qwen/Qwen3-8B-GGUF/tree/main).
   2. Guárdalo dentro de una carpeta destinada a almacenar los modelos que vayas a usar (por ejemplo, `TU_RUTA\Proyecto\Modelos\`).

3. **Arranque del servidor con control de concurrencia en PowerShell:**
   1. Abre una terminal de **PowerShell** y sitúate dentro de la carpeta de los binarios del servidor *(usa comillas si la ruta contiene espacios)*:
      ```powershell
      cd "TU_RUTA\Proyecto\llama-bin"
      ```
   2. Ejecuta el servidor apuntando al modelo local mediante ruta relativa (`..\Modelos\...`) e incluyendo los parámetros de concurrencia (`--parallel 4 -c 8192`):
      ```powershell
      .\llama-server.exe -m "..\Modelos\Qwen3-8B-Q4_K_M.gguf" --jinja -ngl 99 -fa on --parallel 4 -c 8192 --port 8080 --temp 0.6 --top-k 20 --top-p 0.95 --min-p 0 --presence-penalty 1.5 --no-context-shift
      ```

4. **Verificación, Uso y Detención:**
   * **Confirmación de arranque y concurrencia:** El servidor estará operativo cuando la consola confirme la creación de las 4 ranuras de 2.048 tokens y el puerto de escucha:
     ```text
     load_model: initializing, n_slots = 4, n_ctx_slot = 2048, kv_unified = 'false'
     server_on_li: listening on http://127.0.0.1:8080
     ```
   * **Interfaz Web:** Accesible desde cualquier navegador en **`http://127.0.0.1:8080`**.
   * **Detención segura:** Pulsa **`Ctrl + C`** en la ventana de PowerShell.

### Capa CPU (Intel Core Ultra 7 265) y RAM (36,5 GB libres)

* **Cálculo de *embeddings* híbridos:** Utilizamos **`BAAI/bge-m3`** (~2,27 GB en RAM) ejecutado íntegramente en CPU, descartando modelos limitados a 512 tokens como `intfloat/multilingual-e5-small` para no truncar nuestros bloques de 1.000 tokens. Gracias a los 20 núcleos del procesador, el vector de cada consulta se calcula en **menos de 30 milisegundos**.
* **Base de datos vectorial:** Optamos por **Qdrant en modo embebido** (`qdrant-client`, persistido localmente en `./storage/qdrant_db`), descartando FAISS y ChromaDB por su falta de soporte nativo completo para vectores híbridos (densos + dispersos de `bge-m3`) y su menor flexibilidad en filtrado y concurrencia. Funciona dentro del propio proceso Python sin Docker ni privilegios de administrador.
* **Ingesta mensual (`actualizar_docs.py`):** Mantenemos un script en Python para procesar la base consolidada **`Base_de_Conocimiento_Unificada.md`** (~100 páginas) mediante fragmentación en dos pasos (`1.000` tokens con `150` de solapamiento), regenerar los índices en Qdrant embebido y reiniciar el servicio.
* **API, enrutado ligero e interfaz web (`app.py`):** Centralizamos la orquestación en `app.py` con **FastAPI**, que sirve una interfaz sencilla en **HTML/JS puro**, ejecuta un **Router Semántico ligero en CPU** (para filtrado previo de dominio, derivación de urgencias y registro estadístico anonimizado conforme al RGPD Art. 9) y retransmite las respuestas de `llama-server` mediante ***streaming*** para que el usuario vea aparecer el texto progresivamente sin esperas muertas.

