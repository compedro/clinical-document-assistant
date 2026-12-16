# **Guía Operativa de Despliegue: Entorno RAG Híbrido Local desde Cero hasta Prototipo Validado**

Este documento detalla el procedimiento completo, reproducible paso a paso, para instalar, configurar y validar un entorno local de Generación Aumentada por Recuperación (RAG) híbrida sobre equipos Windows 11 sin privilegios de administrador. Su alcance cubre desde una estación de trabajo limpia hasta el hito actual de validación del prototipo modular en consola, integrando inferencia generativa acelerada por GPU, cálculo de *embeddings* y almacenamiento vectorial en CPU/RAM, y exposición remota segura mediante túnel HTTPS.

## **1\. Arquitectura de Reparto de Carga y Requisitos del Equipo**

El diseño del sistema responde a dos restricciones operativas estrictas: la ausencia de permisos de administrador en el sistema operativo (que impide instalar servicios globales, controladores de sistema o contenedores Docker) y una memoria de vídeo limitada a **8 GB de VRAM**. Para evitar la contención de memoria y mantener la capacidad de atender hasta cuatro consultas simultáneas, la arquitectura separa de forma estricta la carga computacional entre el procesador gráfico y la CPU/RAM del sistema.

La tabla siguiente resume la configuración de hardware de referencia sobre la que se ha validado el despliegue y la asignación de componentes en cada capa.

| Componente | Especificación de referencia validada | Responsabilidad en el sistema |
| :---- | :---- | :---- |
| **Sistema operativo** | Windows 11 Education x64 (usuario estándar) | Ejecución íntegra en espacio de usuario mediante binarios portátiles y entornos virtuales locales. |
| **GPU dedicada** | NVIDIA RTX A1000 (8.187 MiB VRAM total) | Ejecución exclusiva de `llama-server.exe` con el modelo `Qwen3-8B` cuantizado (`Q4_K_M`, \~5,03 GB). |
| **CPU** | Intel Core Ultra 7 265 (20 núcleos) | Cálculo de *embeddings* híbridos con `BAAI/bge-m3` y operaciones de recuperación vectorial. |
| **Memoria RAM** | 36,5 GB de RAM libre | Alojamiento en memoria de `BAAI/bge-m3` (\~2,27 GB) e instancia embebida de Qdrant. |

Esta separación garantiza que PyTorch y la base vectorial consuman **0,00 MB de VRAM**, reservando toda la memoria gráfica para los pesos del modelo de lenguaje y la caché KV de concurrencia. Al replicar el entorno en otro equipo, es imprescindible verificar que los controladores NVIDIA CUDA estén operativos y que la GPU disponga de al menos 8 GB de VRAM si se pretende mantener la configuración de cuatro hilos paralelos.

## **2\. Fase 1: Despliegue del Motor de Inferencia en GPU (`llama-server` \+ `Qwen3-8B`)**

El motor de inferencia elegido es `llama.cpp` a través de su servidor HTTP `llama-server.exe`, debido a su mínimo consumo en reposo, su soporte nativo para aceleración CUDA 12.4 y su despliegue portátil sin instaladores. En esta fase se prepara el binario, se verifica la detección de la GPU y se descarga el modelo generativo en formato GGUF.

### **2.1. Obtención de binarios portátiles y verificación de GPU**

Para operar sin privilegios elevados, todo el software del motor de inferencia se aloja en una carpeta de trabajo bajo el directorio del usuario (por ejemplo, `C:\Users\<usuario>\llama` o una unidad de datos local). Los pasos de instalación del motor son los siguientes:

1. Descargar desde las *Releases* oficiales de `ggml-org/llama.cpp` los dos paquetes compilados para Windows x64 con CUDA 12.4: `llama-bXXXX-bin-win-cuda-12.4-x64.zip` (ejecutables principales) y `cudart-llama-bin-win-cuda-12.4-x64.zip` (bibliotecas dinámicas `.dll` de tiempo de ejecución CUDA).  
2. Descomprimir ambos archivos en la misma carpeta de despliegue elegida para `llama-server.exe`.  
3. Abrir una terminal (Símbolo del sistema o PowerShell) en esa carpeta y comprobar que el motor reconoce la tarjeta gráfica dedicada ejecutando el comando de listado de dispositivos:

```
llama-server --list-devices
```

La salida debe confirmar la presencia de `CUDA0: NVIDIA RTX A1000` (o el modelo de GPU equivalente en el equipo de destino). Si el dispositivo CUDA no aparece, el modelo se ejecutaría en CPU con una degradación severa de velocidad, por lo que debe resolverse la presencia de las bibliotecas `cudart` en la misma carpeta antes de continuar.

### **2.2. Descarga y arranque de `Qwen3-8B` con control de concurrencia**

Dentro de la carpeta de `llama-server`, crear el subdirectorio `models\` y descargar desde Hugging Face el archivo `Qwen3-8B-Q4_K_M.gguf` (cuantización de 4 bits *K-Quant Medium*, \~5,03 GB). Se seleccionó este modelo por su baja tasa de alucinaciones documentada (4,8 % en el *leaderboard* de Vectara) y por dejar margen suficiente en 8 GB de VRAM para la caché KV multiusuario.

Para validar inicialmente el rendimiento en un único hilo, se puede lanzar el servidor en modo unitario restringido al *loopback* local (`127.0.0.1`) y protegido por clave de API:

```
llama-server -m models\Qwen3-8B-Q4_K_M.gguf -ngl 99 -c 8192 --port 8080 --api-key <CLAVE_SEGURA>
```

En la estación de referencia, esta prueba unitaria ocupó \~5,8 GB de VRAM y alcanzó una velocidad de generación de \~32,17 tokens/s. Sin embargo, para soportar el flujo RAG con múltiples peticiones simultáneas y evitar la latencia adicional de los bloques de razonamiento interno (`<think>`), el arranque definitivo validado para el prototipo incorpora *Flash Attention* (`-fa on`), cuatro *slots* paralelos (`--parallel 4`) y presupuesto de razonamiento a cero (`--reasoning-budget 0`):

```
llama-server.exe -m models\Qwen3-8B-Q4_K_M.gguf --host 127.0.0.1 --port 8080 --api-key sk-local-dev -ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0
```

Con esta configuración de producción, la ocupación medida en la RTX A1000 mediante `nvidia-smi` es de **7.221 MiB (\~7,05 GB)** de VRAM, dejando **967 MiB libres**. Según las especificaciones de rendimiento del modelo bajo esta configuración, el sistema puede atender de 1 a 2 usuarios simultáneos con ventanas de 4.096 tokens a **25–40 tokens/s**, y de 3 a 4 usuarios simultáneos con ventanas de 2.048 tokens a **10–15 tokens/s** sin desbordar los 8 GB de VRAM. Conviene tener presente que la clave `sk-local-dev` es únicamente un valor de ejemplo para pruebas locales y debe sustituirse por una clave robusta si el servicio se expone de forma remota. Asimismo, el parámetro `-c 8192` repartido entre `--parallel 4` asigna un máximo estático de **`n_ctx_slot = 2048` tokens por conversación**, un límite crítico que condiciona el tamaño del contexto recuperado en fases posteriores.

## **3\. Fase 2: Acceso Remoto Seguro en Redes Restringidas (`Microsoft Dev Tunnels`)**

En entornos educativos o corporativos con cortafuegos perimetrales estrictos e inspección profunda de paquetes (DPI), la exposición directa del puerto en la red local, el reenvío de puertos o herramientas como Cloudflare Quick Tunnel, túneles SSH inversos, LocalTunnel y ngrok suelen resultar bloqueados o interceptados por el antivirus corporativo. La alternativa validada que opera íntegramente en espacio de usuario sobre tráfico HTTPS saliente (puerto 443\) es **Microsoft Dev Tunnels** (`devtunnel.exe`).

Para habilitar el acceso remoto temporal hacia el puerto local `8080` sin depender de cuentas corporativas Microsoft Entra ID, se ejecuta la autenticación mediante cuenta de GitHub y se levanta el túnel saliente:

```
devtunnel user login -g
devtunnel host -p 8080 --allow-anonymous
```

El túnel genera una URL pública HTTPS bajo el dominio `*.devtunnels.ms` que redirige el tráfico cifrado hacia `127.0.0.1:8080`. Dado que se emplea `--allow-anonymous` para facilitar el acceso desde dispositivos cliente externos, la protección frente a usos no autorizados recae directamente en el parámetro `--api-key` de `llama-server.exe`. En la fase futura de integración con el backend web, este túnel pasará a apuntar al puerto del servidor FastAPI en lugar de exponer directamente el motor de inferencia.

## **4\. Fase 3: Preparación del Entorno Python en Espacio de Usuario**

Con el servidor de inferencia operativo en una terminal independiente, el siguiente bloque prepara el espacio de trabajo Python para la ingesta de documentos y la recuperación híbrida. Toda la instalación se realiza a nivel de usuario para evitar solicitudes de elevación UAC en Windows.

### **4.1. Estructura de directorios del proyecto**

Desde una nueva ventana de Símbolo del sistema (CMD) en la carpeta de trabajo elegida, se crea la estructura modular del proyecto `rag_bge_m3` y los archivos iniciales vacíos del código fuente:

```
mkdir rag_bge_m3\data\raw rag_bge_m3\data\processed rag_bge_m3\qdrant_storage rag_bge_m3\src
cd rag_bge_m3
type nul > src\__init__.py
type nul > src\ingest.py
type nul > src\retriever.py
```

Cada directorio cumple una función específica dentro del ciclo de vida de los datos: `data\raw\` almacena los documentos fuente en Markdown (`.md`), `data\processed\` sirve como carpeta auxiliar de preprocesamiento, `qdrant_storage\` persiste en disco las colecciones de Qdrant embebido y `src\` contiene los módulos de ingesta y recuperación.

### **4.2. Instalación de Python 3.12, entorno virtual y dependencias**

Si el equipo no dispone de Python 3.12 en el `PATH` del usuario, se instala mediante `winget` especificando explícitamente el ámbito de usuario (`--scope user`):

```
winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
```

Tras completar la instalación, es necesario **cerrar y volver a abrir la terminal** para que se actualicen las variables de entorno del usuario. A continuación, dentro de la carpeta `rag_bge_m3`, se crea el entorno virtual aislado `.venv`, se actualiza `pip` y se instalan las cuatro bibliotecas base del prototipo (`qdrant-client` para Qdrant embebido, `FlagEmbedding` para `BAAI/bge-m3`, `langchain-text-splitters` para la segmentación Markdown y `httpx` para las peticiones HTTP hacia `llama-server`):

```
python -m venv .venv
.venv\Scripts\activate
python -m pip install --upgrade pip
pip install qdrant-client FlagEmbedding langchain-text-splitters httpx
```

Para garantizar que todo el equipo trabaje exactamente con las mismas versiones de paquetes al replicar el entorno en otra máquina, se recomienda exportar las dependencias fijadas mediante `pip freeze > requirements.txt` en el equipo principal e instalarlas en los equipos secundarios con `pip install -r requirements.txt`. Antes de pasar a la descarga de modelos, conviene verificar que las cuatro dependencias se importan sin errores ejecutando la comprobación rápida siguiente:

```
python -c "import qdrant_client, FlagEmbedding, langchain_text_splitters, httpx; print('Entorno listo')"
```

## **5\. Fase 4: Validación del Modelo de *Embeddings* `BAAI/bge-m3` en CPU**

El modelo `BAAI/bge-m3` (\~2,27 GB en RAM) se seleccionó frente a alternativas ligeras como `intfloat/multilingual-e5-small` por dos motivos técnicos: su ventana de contexto ampliada de hasta 8.192 tokens (frente al límite de 512 tokens de `e5-small`, que truncaría tablas clínicas de 400 a 750 tokens) y su capacidad nativa para generar en una sola pasada tanto vectores densos de **1.024 dimensiones** como pesos léxicos dispersos para términos exactos de farmacología y biomarcadores. Gracias a los 20 núcleos de la CPU de referencia, el cálculo del vector de cada consulta se completa en **menos de 30 milisegundos**.

Antes de indexar el corpus completo, se recomienda ejecutar un script de prueba unitaria (`src\test_bge_m3.py`) que fuerce la carga en CPU (`device="cpu"`, `use_fp16=False`). En la primera ejecución, el modelo se descarga automáticamente en la caché local del perfil de usuario (`%USERPROFILE%\.cache\huggingface\hub`). En la estación de referencia, esta primera descarga e inicialización tardó **46,67 segundos**, reduciéndose a **menos de 1,0 segundo** en ejecuciones posteriores desde caché, con **0,00 MB de VRAM** ocupados en la GPU por PyTorch.

La validación explícita de `0,00 MB` en GPU mediante `torch.cuda.memory_allocated()` es fundamental antes de indexar: si PyTorch detecta CUDA disponible y no se especifica `device="cpu"`, intentará reservar memoria en la RTX A1000 y colisionará con los 7,05 GB ocupados por `llama-server.exe`.

## **6\. Fase 5: Ingesta de Documentos e Indexación Híbrida en Qdrant Embebido**

Una vez validado el entorno y el cálculo de *embeddings* en CPU, se procede a indexar el conocimiento clínico en la base vectorial local. Qdrant en modo embebido opera directamente desde Python (`QdrantClient(path="qdrant_storage")`) sin requerir servidores externos ni Docker, y almacena en cada punto tanto el vector denso como el vector disperso.

### **6.1. Preparación del corpus y configuración de la colección híbrida**

El documento maestro consolidado (`Base_de_Conocimiento_Unificada.md`, de aproximadamente 100 páginas que unifican guías clínicas ESMO 2022, Consenso 2026 y materiales de pacientes ATUVIBI) debe copiarse dentro de `data\raw\`. El prototipo `src\ingest.py` lee los archivos Markdown de esa carpeta, segmenta por tres niveles de encabezado (`#`, `##`, `###`) mediante división recursiva (dejando para la fase de integración definitiva el alineamiento con cuatro niveles `H1–H4` y `MarkdownTextSplitter` de 1.000 tokens con 150 de solapamiento), genera identificadores deterministas mediante `uuid.uuid5` y crea la colección híbrida `documentos_md` en `qdrant_storage\` con la siguiente configuración vectorial:

* **Vector denso (`dense`):** 1.024 dimensiones con métrica de similitud Coseno.  
* **Vector disperso (`sparse`):** configurado con `Modifier.NONE` para almacenar los pesos léxicos generados directamente por `BAAI/bge-m3`.  
* **Longitud máxima de codificación (`max_length=2048`):** configurada expresamente en `ingest.py` para evitar el truncamiento de bloques largos y tablas clínicas densas durante la generación de *embeddings*.

### **6.2. Regla de bloqueo en disco y resultado de la ingesta**

Dado que Qdrant embebido gestiona los archivos de almacenamiento directamente dentro del proceso Python, **bloquea la carpeta `qdrant_storage\` mientras existe una conexión abierta**. Por ello, nunca debe ejecutarse `python src\ingest.py` mientras otro proceso (como `retriever.py` o el futuro servidor web) mantenga abierto el cliente de Qdrant.

Al ejecutar la ingesta sobre `Base_de_Conocimiento_Unificada.md`:

```
python src\ingest.py
```

El prototipo validado generó e indexó exactamente **84 *chunks***, cifra situada dentro del rango esperado de 80 a 120 fragmentos para el volumen del corpus unificado.

## **7\. Fase 6: Recuperación Híbrida y Validación *End-to-End***

Con `llama-server.exe` escuchando en `127.0.0.1:8080` y la colección `documentos_md` poblada en `qdrant_storage\`, el script `src\retriever.py` cierra el ciclo completo de RAG. Al recibir una consulta por consola, codifica la pregunta con `BAAI/bge-m3` (`max_length=1024`), ejecuta una búsqueda híbrida mediante *Reciprocal Rank Fusion* (RRF) recuperando los **Top-K \= 5** fragmentos más relevantes e inyecta ese contexto junto con un *System Prompt* estricto de *Closed-Book QA* hacia `http://127.0.0.1:8080/v1/chat/completions` mediante `httpx` con la cabecera `Authorization: Bearer <API_KEY>`.

### **7.1. Batería de pruebas ejecutadas y resultados empíricos**

Para validar tanto la precisión extractiva sobre tablas densas como la capacidad de abstención ante preguntas fuera de alcance, se ejecutaron tres pruebas de control sobre el prototipo completo (`python src\retriever.py`). La tabla siguiente recoge los resultados verificados en consola.

| Prueba ejecutada | Comportamiento de recuperación (RRF `Top-K = 5`) | Resultado generado por `Qwen3-8B` |
| :---- | :---- | :---- |
| **Terapias dirigidas (`IDH1` y `FGFR2`)** | Recuperó secciones `4.1`, `6.3` (\#2 con `0.7` y \#3 con `0.375`), `4.2` y `3.4`. | Identificó **ivosidenib** (ensayo ClarIDHy; FDA y EMA según Consenso 2026\) y **pemigatinib**, **futibatinib** (FDA y EMA) e **infigratinib** (solo FDA), citando la sección `6.3`. |
| **Sintomatología de obstrucción biliar** | Recuperó secciones `1.2`, `3.2` y `3.1` (\#4 con `0.3611`). | Enumeró **ictericia**, **coluria**, **acolia** y **prurito**, citando con exactitud la sección `3.1. Presentación clínica y síntomas`. |
| **Pregunta trampa fuera de dominio** (ibuprofeno y cáncer de pulmón) | RRF devolvió 5 fragmentos por posición relativa (secciones `9.2`, `9.3` y `5.2`, cerrando en `0.2909`). | Obedeció el *System Prompt* y se abstuvo literalmente: *"No dispongo de esa información en la documentación."* |

La prueba fuera de dominio evidencia un aspecto arquitectónico clave: dado que la fusión RRF puntúa según la posición relativa en los rankings denso y disperso, Qdrant siempre devolverá `Top-K` fragmentos aunque la consulta sea ajena al corpus. El control en la capa de generación evita la alucinación en este prototipo, y justifica la incorporación posterior de un Router Semántico ligero en CPU que filtre estas peticiones antes de consumir tiempo de GPU.

### **7.2. Consideración sobre el límite de contexto bajo concurrencia**

Con la configuración `llama-server` de `--parallel 4 -c 8192`, cada *slot* simultáneo dispone de `n_ctx_slot = 2048` tokens. Si se recuperan `Top-K = 5` fragmentos cercanos a los 1.000 tokens, el contexto enviado puede superar la ventana asignada a un *slot* individual. Por ello, durante las pruebas de concurrencia en la siguiente fase será necesario ajustar `Top-K` (entre 3 y 5), reducir `--parallel` a `2` o ampliar el parámetro `-c` si la VRAM disponible (\~967 MiB libres) lo permite.

## **8\. Lista de Verificación para Reproducción y Estado Actual del Desarrollo**

Para replicar el entorno desde cero en otro equipo Windows 11 con GPU compatible y sin permisos de administrador, los integrantes del equipo deben seguir esta secuencia de comprobación:

1. Descomprimir los binarios de `llama.cpp` (CUDA 12.4) y las bibliotecas `cudart`, verificar la GPU con `llama-server --list-devices` y descargar `Qwen3-8B-Q4_K_M.gguf` en `models\`.  
2. Arrancar `llama-server.exe` en `127.0.0.1:8080` con `-ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0` y una clave en `--api-key`, comprobando la ocupación de VRAM con `nvidia-smi`.  
3. Si se requiere acceso externo desde redes restringidas, autenticar `devtunnel user login -g` y abrir el túnel HTTPS con `devtunnel host -p 8080 --allow-anonymous`.  
4. Crear la estructura `rag_bge_m3\{data\raw,data\processed,qdrant_storage,src}`, instalar Python 3.12 con `--scope user`, activar `.venv` e instalar `qdrant-client`, `FlagEmbedding`, `langchain-text-splitters` y `httpx` (o `pip install -r requirements.txt`).  
5. Validar la carga de `BAAI/bge-m3` en CPU (`device="cpu"`, `use_fp16=False`) confirmando **0,00 MB de VRAM** en PyTorch.  
6. Copiar `Base_de_Conocimiento_Unificada.md` en `data\raw\` y ejecutar `python src\ingest.py` (asegurándose de que ningún otro proceso bloquee `qdrant_storage\`), verificando la indexación de los 84 *chunks*.  
7. Ejecutar `python src\retriever.py` con consultas clínicas y preguntas fuera de dominio para confirmar la recuperación híbrida y la abstención controlada.

### **Hoja de ruta abierta hacia la integración en FastAPI**

Este documento cierra la validación del **prototipo modular en consola (Paso 13 de la bitácora)**. Quedan abiertos para la siguiente fase de desarrollo los hitos de integración en producción: construir el servidor web `app.py` en FastAPI cargando `BAAI/bge-m3` y Qdrant una sola vez en memoria con *streaming* hacia una interfaz en HTML/JS puro; alinear la segmentación definitiva de cuatro niveles (`H1–H4`) y el `MarkdownTextSplitter` de 1.000 tokens con 150 de solapamiento; incorporar el Router Semántico ligero en CPU junto con el registro estadístico minimizado conforme al RGPD Art. 9; redirigir `devtunnel.exe` hacia FastAPI; y validar el conjunto completo con una batería de 15 a 20 consultas clínicas de control.

