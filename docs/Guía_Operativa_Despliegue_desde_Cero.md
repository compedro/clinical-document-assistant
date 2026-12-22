# Guía Operativa de Despliegue: Entorno RAG Híbrido Local desde Cero hasta Prototipo Validado

Este documento detalla el procedimiento completo, reproducible paso a paso, para instalar, configurar y validar un entorno local de Generación Aumentada por Recuperación (RAG) híbrida sobre equipos Windows 11 sin privilegios de administrador. Su alcance cubre desde una estación de trabajo limpia hasta el hito actual de validación del prototipo modular en consola, integrando inferencia generativa acelerada por GPU, cálculo de *embeddings* y almacenamiento vectorial en CPU/RAM, y exposición remota segura mediante túnel HTTPS.

## 1. Arquitectura de Reparto de Carga y Requisitos del Equipo

El diseño del sistema responde a dos restricciones operativas estrictas: la ausencia de permisos de administrador en el sistema operativo (que impide instalar servicios globales, controladores de sistema o contenedores Docker) y una memoria de vídeo limitada a **8 GB de VRAM**. Para evitar la contención de memoria y mantener la capacidad de atender hasta cuatro consultas simultáneas, la arquitectura separa de forma estricta la carga computacional entre el procesador gráfico y la CPU/RAM del sistema.

La tabla siguiente resume la configuración de hardware de referencia sobre la que se ha validado el despliegue y la asignación de componentes en cada capa.

| Componente | Especificación de referencia validada | Responsabilidad en el sistema |
| :---- | :---- | :---- |
| **Sistema operativo** | Windows 11 Education x64 (usuario estándar) | Ejecución íntegra en espacio de usuario mediante binarios portátiles y entornos virtuales locales. |
| **GPU dedicada** | NVIDIA RTX A1000 (8.187 MiB VRAM total) | Ejecución exclusiva de `llama-server.exe` con el modelo `Qwen3-8B` cuantizado (`Q4_K_M`, ~5,03 GB). |
| **CPU** | Intel Core Ultra 7 265 (20 núcleos) | Cálculo de *embeddings* híbridos con `BAAI/bge-m3` y operaciones de recuperación vectorial. |
| **Memoria RAM** | 36,5 GB de RAM libre | Alojamiento en memoria de `BAAI/bge-m3` (~2,27 GB) e instancia embebida de Qdrant. |

Esta separación garantiza que PyTorch y la base vectorial consuman **0,00 MB de VRAM**, reservando toda la memoria gráfica para los pesos del modelo de lenguaje y la caché KV de concurrencia. Al replicar el entorno en otro equipo, es imprescindible verificar que los controladores NVIDIA CUDA estén operativos y que la GPU disponga de al menos 8 GB de VRAM si se pretende mantener la configuración de cuatro hilos paralelos.

## 2. Fase 1: Despliegue del Motor de Inferencia en GPU (`llama-server` + `Qwen3-8B`)

El motor de inferencia elegido es `llama.cpp` a través de su servidor HTTP `llama-server.exe`, debido a su mínimo consumo en reposo, su soporte nativo para aceleración CUDA 12.4 y su despliegue portátil sin instaladores. En esta fase se prepara el binario, se verifica la detección de la GPU y se descarga el modelo generativo en formato GGUF.

### 2.1. Obtención de binarios portátiles y verificación de GPU

Para operar sin privilegios elevados, todo el software del motor de inferencia se aloja en una carpeta de trabajo bajo el directorio del usuario (por ejemplo, `C:\Users\<usuario>\llama` o una unidad de datos local). Los pasos de instalación del motor son los siguientes:

1. Descargar desde las *Releases* oficiales de `ggml-org/llama.cpp` los dos paquetes compilados para Windows x64 con CUDA 12.4: `llama-bXXXX-bin-win-cuda-12.4-x64.zip` (ejecutables principales) y `cudart-llama-bin-win-cuda-12.4-x64.zip` (bibliotecas dinámicas `.dll` de tiempo de ejecución CUDA).  
2. Descomprimir ambos archivos en la misma carpeta de despliegue elegida para `llama-server.exe`.  
3. Abrir una terminal (Símbolo del sistema o PowerShell) en esa carpeta y comprobar que el motor reconoce la tarjeta gráfica dedicada ejecutando el comando de listado de dispositivos:

```cmd
llama-server --list-devices
```

La salida debe confirmar la presencia de `CUDA0: NVIDIA RTX A1000` (o el modelo de GPU equivalente en el equipo de destino). Si el dispositivo CUDA no aparece, el modelo se ejecutaría en CPU con una degradación severa de velocidad, por lo que debe resolverse la presencia de las bibliotecas `cudart` en la misma carpeta antes de continuar.

### 2.2. Descarga y arranque de `Qwen3-8B` con control de concurrencia

Dentro de la carpeta de `llama-server`, crear el subdirectorio `models\` y descargar desde Hugging Face el archivo `Qwen3-8B-Q4_K_M.gguf` (cuantización de 4 bits *K-Quant Medium*, ~5,03 GB). Se seleccionó este modelo por su baja tasa de alucinaciones documentada (4,8 % en el *leaderboard* de Vectara) y por dejar margen suficiente en 8 GB de VRAM para la caché KV multiusuario.

Para validar inicialmente el rendimiento en un único hilo, se puede lanzar el servidor en modo unitario restringido al *loopback* local (`127.0.0.1`) y protegido por clave de API:

```cmd
llama-server -m models\Qwen3-8B-Q4_K_M.gguf -ngl 99 -c 8192 --port 8080 --api-key <CLAVE_SEGURA>
```

En la estación de referencia, esta prueba unitaria ocupó ~5,8 GB de VRAM y alcanzó una velocidad de generación de ~32,17 tokens/s. Sin embargo, para soportar el flujo RAG con múltiples peticiones simultáneas y evitar la latencia adicional de los bloques de razonamiento interno (`<think>`), el arranque definitivo validado para el prototipo incorpora *Flash Attention* (`-fa on`), cuatro *slots* paralelos (`--parallel 4`) y presupuesto de razonamiento a cero (`--reasoning-budget 0`):

```cmd
llama-server.exe -m models\Qwen3-8B-Q4_K_M.gguf --host 127.0.0.1 --port 8080 --api-key sk-local-dev -ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0
```

Con esta configuración de producción, la ocupación medida en la RTX A1000 mediante `nvidia-smi` es de **7.221 MiB (~7,05 GB)** de VRAM, dejando **967 MiB libres**. Según las especificaciones de rendimiento del modelo bajo esta configuración, el sistema puede atender de 1 a 2 usuarios simultáneos con ventanas de 4.096 tokens a **25–40 tokens/s**, y de 3 a 4 usuarios simultáneos con ventanas de 2.048 tokens a **10–15 tokens/s** sin desbordar los 8 GB de VRAM. Conviene tener presente que la clave `sk-local-dev` es únicamente un valor de ejemplo para pruebas locales y debe sustituirse por una clave robusta si el servicio se expone de forma remota. Asimismo, el parámetro `-c 8192` repartido entre `--parallel 4` asigna un máximo estático de **`n_ctx_slot = 2048` tokens por conversación**, un límite crítico que condiciona el tamaño del contexto recuperado en fases posteriores.

## 3. Fase 2: Acceso Remoto Seguro en Redes Restringidas (`Microsoft Dev Tunnels`)

En entornos educativos o corporativos con cortafuegos perimetrales estrictos e inspección profunda de paquetes (DPI), la exposición directa del puerto en la red local, el reenvío de puertos o herramientas como Cloudflare Quick Tunnel, túneles SSH inversos, LocalTunnel y ngrok suelen resultar bloqueados o interceptados por el antivirus corporativo. La alternativa validada que opera íntegramente en espacio de usuario sobre tráfico HTTPS saliente (puerto 443) es **Microsoft Dev Tunnels** (`devtunnel.exe`).

Para habilitar el acceso remoto temporal hacia el puerto local `8080` sin depender de cuentas corporativas Microsoft Entra ID, se ejecuta la autenticación mediante cuenta de GitHub y se levanta el túnel saliente:

```cmd
devtunnel user login -g
devtunnel host -p 8080 --allow-anonymous
```

El túnel genera una URL pública HTTPS bajo el dominio `*.devtunnels.ms` que redirige el tráfico cifrado hacia `127.0.0.1:8080`. Dado que se emplea `--allow-anonymous` para facilitar el acceso desde dispositivos cliente externos, la protección frente a usos no autorizados recae directamente en el parámetro `--api-key` de `llama-server.exe`. En la fase futura de integración con el backend web, este túnel pasará a apuntar al puerto del servidor FastAPI en lugar de exponer directamente el motor de inferencia.

## 4. Fase 3: Preparación del Entorno Python en Espacio de Usuario

Con el servidor de inferencia operativo en una terminal independiente, el siguiente bloque prepara el espacio de trabajo Python para la ingesta de documentos y la recuperación híbrida. Toda la instalación se realiza a nivel de usuario para evitar solicitudes de elevación UAC en Windows.

### 4.1. Estructura de directorios del proyecto

Desde una nueva ventana de Símbolo del sistema (CMD) en la carpeta de trabajo elegida, se crea la estructura modular del proyecto \`rag\_bge\_m3\` y los archivos iniciales vacíos del código fuente (que se rellenarán en las fases siguientes):

```cmd
mkdir rag_bge_m3\data\raw rag_bge_m3\data\processed rag_bge_m3\qdrant_storage rag_bge_m3\src
cd rag_bge_m3
type nul > src\__init__.py
type nul > src\test_bge_m3.py
type nul > src\ingest.py
type nul > src\retriever.py
```

Cada directorio cumple una función específica dentro del ciclo de vida de los datos: `data\raw\` almacena los documentos fuente en Markdown (`.md`), `data\processed\` sirve como carpeta auxiliar de preprocesamiento, `qdrant_storage\` persiste en disco las colecciones de Qdrant embebido y `src\` contiene los módulos de ingesta y recuperación.

### 4.2. Instalación de Python 3.12, entorno virtual y dependencias

Si el equipo no dispone de Python 3.12 en el `PATH` del usuario, se instala mediante `winget` especificando explícitamente el ámbito de usuario (`--scope user`):

```cmd
winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
```

Tras completar la instalación, es necesario **cerrar y volver a abrir la terminal** para que se actualicen las variables de entorno del usuario. A continuación, dentro de la carpeta `rag_bge_m3`, se crea el entorno virtual aislado `.venv`, se actualiza `pip` y se instalan las cuatro bibliotecas base del prototipo (`qdrant-client` para Qdrant embebido, `FlagEmbedding` para `BAAI/bge-m3`, `langchain-text-splitters` para la segmentación Markdown y `httpx` para las peticiones HTTP hacia `llama-server`):

```cmd
python -m venv .venv
.venv\Scripts\activate
python -m pip install --upgrade pip
pip install qdrant-client FlagEmbedding langchain-text-splitters httpx
```

Para garantizar que todo el equipo trabaje exactamente con las mismas versiones de paquetes al replicar el entorno en otra máquina, se recomienda exportar las dependencias fijadas mediante `pip freeze > requirements.txt` en el equipo principal e instalarlas en los equipos secundarios con `pip install -r requirements.txt`. Antes de pasar a la descarga de modelos, conviene verificar que las cuatro dependencias se importan sin errores ejecutando la comprobación rápida siguiente:

```cmd
python -c "import qdrant_client, FlagEmbedding, langchain_text_splitters, httpx; print('Entorno listo')"
```

## 5. Fase 4: Validación del Modelo de *Embeddings* `BAAI/bge-m3` en CPU

El modelo `BAAI/bge-m3` (~2,27 GB en RAM) se seleccionó frente a alternativas ligeras como `intfloat/multilingual-e5-small` por dos motivos técnicos: su ventana de contexto ampliada de hasta 8.192 tokens (frente al límite de 512 tokens de `e5-small`, que truncaría tablas clínicas de 400 a 750 tokens) y su capacidad nativa para generar en una sola pasada tanto vectores densos de **1.024 dimensiones** como pesos léxicos dispersos para términos exactos de farmacología y biomarcadores. Gracias a los 20 núcleos de la CPU de referencia, el cálculo del vector de cada consulta se completa en **menos de 30 milisegundos**.

Antes de indexar el corpus completo, es necesario rellenar y ejecutar el script de prueba unitaria `src\test_bge_m3.py` para forzar la carga en CPU (`device="cpu"`, `use_fp16=False`). En la primera ejecución, el modelo se descarga automáticamente en la caché local del perfil de usuario (`%USERPROFILE%\.cache\huggingface\hub`). En la estación de referencia, esta primera descarga e inicialización tardó **46,67 segundos**, reduciéndose a **menos de 1,0 segundo** en ejecuciones posteriores desde caché, con **0,00 MB de VRAM** ocupados en la GPU por PyTorch.

<details>
<summary>Ver código de <code>src\test_bge_m3.py</code></summary>

```python
import time
import torch
from FlagEmbedding import BGEM3FlagModel

def main():
    print("Cargando BAAI/bge-m3 en CPU...")
    t0 = time.perf_counter()
    
    # Forzar ejecución en CPU y FP32 para evitar colisión de VRAM con llama-server
    model = BGEM3FlagModel(
        "BAAI/bge-m3",
        device="cpu",
        use_fp16=False
    )
    t_load = time.perf_counter() - t0
    print(f"Modelo inicializado en {t_load:.2f} segundos.")

    # Verificación estricta de consumo de VRAM en GPU
    if torch.cuda.is_available():
        vram_bytes = torch.cuda.memory_allocated()
        vram_mb = vram_bytes / (1024 ** 2)
        print(f"VRAM ocupada por PyTorch: {vram_mb:.2f} MB")
        assert vram_mb == 0.0, "ALERTA: PyTorch está consumiendo VRAM en la GPU."
    else:
        print("CUDA no detectado por PyTorch (ejecución 100% CPU).")

    # Prueba de latencia de inferencia (denso + disperso)
    consulta = "¿Cuáles son las terapias dirigidas aprobadas para mutaciones IDH1 y fusiones FGFR2?"
    t1 = time.perf_counter()
    salida = model.encode(
        [consulta],
        return_dense=True,
        return_sparse=True,
        return_colbert_vecs=False
    )
    t_infer = (time.perf_counter() - t1) * 1000

    dim_densa = len(salida["dense_vecs"][0])
    num_tokens_dispersos = len(salida["lexical_weights"][0])
    print(f"Codificación completada en {t_infer:.2f} ms | Dimensión densa: {dim_densa} | Términos léxicos: {num_tokens_dispersos}")

if __name__ == "__main__":
    main()

```

</details>

Con el entorno virtual `.venv` activado desde la raíz de `rag_bge_m3`, ejecuta la comprobación:

```cmd
python src\test_bge_m3.py
```

La salida debe confirmar **`0.00 MB`** de VRAM asignada por PyTorch en GPU y mostrar las dimensiones del vector denso (`1024`) junto con los pesos léxicos dispersos. La validación explícita de `0,00 MB` mediante `torch.cuda.memory_allocated()` es fundamental antes de indexar: si PyTorch detecta CUDA disponible y no se especifica `device="cpu"`, intentará reservar memoria en la RTX A1000 y colisionará con los 7,05 GB ocupados por `llama-server.exe`.

## 6. Fase 5: Ingesta de Documentos e Indexación Híbrida en Qdrant Embebido

Una vez validado el entorno y el cálculo de *embeddings* en CPU, se procede a indexar el conocimiento clínico en la base vectorial local. Qdrant en modo embebido opera directamente desde Python (`QdrantClient(path="qdrant_storage")`) sin requerir servidores externos ni Docker, y almacena en cada punto tanto el vector denso como el vector disperso.

### 6.1. Preparación del corpus y configuración de la colección híbrida

El documento maestro consolidado (`Base_de_Conocimiento_Unificada.md`, de aproximadamente 100 páginas que unifican guías clínicas ESMO 2022, Consenso 2026 y materiales de pacientes ATUVIBI) no se distribuye en el repositorio público por tratarse de un corpus privado; debe solicitarse por el canal interno del equipo y copiarse dentro de `data\raw\`.

El prototipo `src\ingest.py` lee los archivos Markdown de esa carpeta, segmenta por tres niveles de encabezado (`#`, `##`, `###`) mediante división recursiva (dejando para la fase de integración definitiva el alineamiento con cuatro niveles `H1–H4` y `MarkdownTextSplitter` de 1.000 tokens con 150 de solapamiento), genera identificadores deterministas mediante `uuid.uuid5` y crea la colección híbrida `documentos_md` en `qdrant_storage\` con la siguiente configuración vectorial:

* **Vector denso (`dense`):** 1.024 dimensiones con métrica de similitud Coseno.
* **Vector disperso (`sparse`):** configurado con `Modifier.NONE` para almacenar los pesos léxicos generados directamente por `BAAI/bge-m3`.
* **Longitud máxima de codificación (`max_length=2048`):** configurada expresamente en `ingest.py` para evitar el truncamiento de bloques largos y tablas clínicas densas durante la generación de *embeddings*.

Antes de lanzar la indexación, guarda el siguiente código en `src\ingest.py`:

<details>
<summary>Ver código de <code>src\ingest.py</code></summary>

```python
import uuid
from pathlib import Path
from FlagEmbedding import BGEM3FlagModel
from langchain_text_splitters import MarkdownHeaderTextSplitter, RecursiveCharacterTextSplitter
from qdrant_client import QdrantClient, models

RAW_DIR = Path("data/raw")
STORAGE_DIR = "qdrant_storage"
COLLECTION_NAME = "documentos_md"
NAMESPACE_UUID = uuid.NAMESPACE_DNS

def convertir_sparse_a_qdrant(lexical_weights: dict) -> models.SparseVector:
    indices = []
    values = []
    for token_id, weight in lexical_weights.items():
        indices.append(int(token_id))
        values.append(float(weight))
    return models.SparseVector(indices=indices, values=values)

def main():
    archivos_md = list(RAW_DIR.glob("*.md"))
    if not archivos_md:
        raise FileNotFoundError(f"No se encontraron archivos .md en {RAW_DIR.resolve()}")

    # 1. Configuración de segmentación jerárquica (H1, H2, H3) + división recursiva
    headers_to_split_on = [
        ("#", "H1"),
        ("##", "H2"),
        ("###", "H3"),
    ]
    md_splitter = MarkdownHeaderTextSplitter(
        headers_to_split_on=headers_to_split_on,
        strip_headers=False
    )
    recursive_splitter = RecursiveCharacterTextSplitter(
        chunk_size=1800,
        chunk_overlap=200
    )

    chunks_totales = []
    for ruta in archivos_md:
        texto = ruta.read_text(encoding="utf-8")
        secciones = md_splitter.split_text(texto)
        sub_chunks = recursive_splitter.split_documents(secciones)
        for doc in sub_chunks:
            doc.metadata["source"] = ruta.name
            chunks_totales.append(doc)

    print(f"Total de fragmentos generados: {len(chunks_totales)}")

    # 2. Carga de BAAI/bge-m3 estrictamente en CPU
    model = BGEM3FlagModel("BAAI/bge-m3", device="cpu", use_fp16=False)

    # 3. Inicialización de Qdrant embebido (bloquea qdrant_storage mientras esté abierto)
    client = QdrantClient(path=STORAGE_DIR)

    if client.collection_exists(COLLECTION_NAME):
        client.delete_collection(COLLECTION_NAME)

    client.create_collection(
        collection_name=COLLECTION_NAME,
        vectors_config={
            "dense": models.VectorParams(
                size=1024,
                distance=models.Distance.COSINE
            )
        },
        sparse_vectors_config={
            "sparse": models.SparseVectorParams(
                modifier=models.Modifier.NONE
            )
        }
    )

    # 4. Codificación e inserción de puntos
    puntos = []
    textos = [c.page_content for c in chunks_totales]
    
    print("Calculando embeddings híbridos (max_length=2048)...")
    embeddings = model.encode(
        textos,
        batch_size=8,
        max_length=2048,
        return_dense=True,
        return_sparse=True,
        return_colbert_vecs=False
    )

    for idx, doc in enumerate(chunks_totales):
        # ID determinista basado en contenido y metadatos
        clave_unica = f"{doc.metadata.get('source')}_{idx}_{doc.page_content[:100]}"
        point_id = str(uuid.uuid5(NAMESPACE_UUID, clave_unica))

        vector_denso = embeddings["dense_vecs"][idx].tolist()
        vector_disperso = convertir_sparse_a_qdrant(embeddings["lexical_weights"][idx])

        payload = {
            "text": doc.page_content,
            "metadata": doc.metadata
        }

        puntos.append(
            models.PointStruct(
                id=point_id,
                vector={
                    "dense": vector_denso,
                    "sparse": vector_disperso
                },
                payload=payload
            )
        )

    client.upsert(collection_name=COLLECTION_NAME, points=puntos)
    print(f"Indexación completada: {len(puntos)} chunks almacenados en '{COLLECTION_NAME}'.")
    client.close()

if __name__ == "__main__":
    main()

```

</details>

### 6.2. Regla de bloqueo en disco y resultado de la ingesta

Dado que Qdrant embebido gestiona los archivos de almacenamiento directamente dentro del proceso Python, **bloquea la carpeta `qdrant_storage\` mientras existe una conexión abierta**. Por ello, nunca debe ejecutarse `python src\ingest.py` mientras otro proceso (como `retriever.py` o el futuro servidor web) mantenga abierto el cliente de Qdrant.

Al ejecutar la ingesta sobre `Base_de_Conocimiento_Unificada.md` con el entorno `.venv` activado:

```cmd
python src\ingest.py
```

El prototipo validado generó e indexó exactamente **84 *chunks***, cifra situada dentro del rango esperado de 80 a 120 fragmentos para el volumen del corpus unificado.

## 7. Fase 6: Recuperación Híbrida y Validación *End-to-End*

Con `llama-server.exe` escuchando en `127.0.0.1:8080` y la colección `documentos_md` poblada en `qdrant_storage\`, el script `src\retriever.py` cierra el ciclo completo de RAG. Al recibir una consulta por consola, codifica la pregunta con `BAAI/bge-m3` (`max_length=1024`), ejecuta una búsqueda híbrida mediante *Reciprocal Rank Fusion* (RRF) recuperando los **Top-K = 5** fragmentos más relevantes e inyecta ese contexto junto con un *System Prompt* estricto de *Closed-Book QA* hacia `[http://127.0.0.1:8080]` mediante `httpx` con la cabecera `Authorization: Bearer <API_KEY>`.

> **Nota sobre la clave de API:** El valor `API_KEY = "sk-local-dev"` del prototipo debe coincidir exactamente con el parámetro `--api-key` con el que se arrancó `llama-server.exe` en la Fase 1 (se recomienda sustituirlo por una clave robusta o leerlo mediante variable de entorno si se utiliza de forma remota).

Guarda el siguiente código en `src\retriever.py`:

<details>
<summary>Ver código de <code>src\retriever.py</code></summary>

```python
import httpx
from FlagEmbedding import BGEM3FlagModel
from qdrant_client import QdrantClient, models

STORAGE_DIR = "qdrant_storage"
COLLECTION_NAME = "documentos_md"
LLAMA_SERVER_URL = "http://127.0.0.1:8080"
API_KEY = "sk-local-dev"
TOP_K = 5

SYSTEM_PROMPT = (
    "Eres un asistente clínico especializado. Responde ÚNICA Y EXCLUSIVAMENTE "
    "utilizando la información contenida en el contexto proporcionado a continuación. "
    "Cita siempre la sección correspondiente si aparece en el texto. "
    "Si la respuesta no se encuentra explícitamente en el contexto, responde literalmente: "
    '"No dispongo de esa información en la documentación." '
    "No utilices conocimiento externo ni hagas suposiciones."
)

def recuperar_contexto(client: QdrantClient, model: BGEM3FlagModel, pregunta: str):
    salida = model.encode(
        [pregunta],
        max_length=1024,
        return_dense=True,
        return_sparse=True,
        return_colbert_vecs=False,
    )

    q_dense = salida["dense_vecs"][0].tolist()
    lexical = salida["lexical_weights"][0]
    q_sparse = models.SparseVector(
        indices=[int(k) for k in lexical.keys()],
        values=[float(v) for v in lexical.values()],
    )

    # Consulta híbrida con fusión RRF (Reciprocal Rank Fusion)
    resultados = client.query_points(
        collection_name=COLLECTION_NAME,
        prefetch=[
            models.Prefetch(query=q_dense, using="dense", limit=TOP_K * 2),
            models.Prefetch(query=q_sparse, using="sparse", limit=TOP_K * 2),
        ],
        query=models.FusionQuery(fusion=models.Fusion.RRF),
        limit=TOP_K,
        with_payload=True,
    )
    return resultados.points

def generar_respuesta(pregunta: str, fragmentos: list) -> str:
    bloques_contexto = []
    for i, punto in enumerate(fragmentos, start=1):
        meta = punto.payload.get("metadata", {})
        ruta_seccion = " > ".join(
            [v for k, v in meta.items() if k in ("H1", "H2", "H3")]
        )
        texto = punto.payload.get("text", "")
        bloques_contexto.append(
            f"[Fragmento {i} | Score RRF: {punto.score:.4f} | Sección: {ruta_seccion}]\n{texto}"
        )

    contexto_unido = "\n\n---\n\n".join(bloques_contexto)

    payload_http = {
        "model": "Qwen3-8B",
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": f"Contexto documental:\n{contexto_unido}\n\nPregunta: {pregunta}",
            },
        ],
        "temperature": 0.1,
        "max_tokens": 768,
    }

    headers = {
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json",
    }

    with httpx.Client(timeout=60.0) as http_client:
        resp = http_client.post(LLAMA_SERVER_URL, json=payload_http, headers=headers)
        resp.raise_for_status()
        data = resp.json()
        return data["choices"][0]["message"]["content"]

def main():
    print("Inicializando retriever híbrido en CPU...")
    model = BGEM3FlagModel("BAAI/bge-m3", device="cpu", use_fp16=False)
    client = QdrantClient(path=STORAGE_DIR)

    try:
        while True:
            pregunta = input("\nConsulta clínica (o 'salir'): ").strip()
            if not pregunta or pregunta.lower() in ("salir", "exit", "quit"):
                break

            puntos = recuperar_contexto(client, model, pregunta)
            print("\n--- Fragmentos recuperados (RRF) ---")
            for idx, p in enumerate(puntos, 1):
                meta = p.payload.get("metadata", {})
                print(
                    f"#{idx} | Score: {p.score:.4f} | "
                    f"H2: {meta.get('H2', 'N/A')} | H3: {meta.get('H3', 'N/A')}"
                )

            print("\n--- Respuesta Qwen3-8B ---")
            respuesta = generar_respuesta(pregunta, puntos)
            print(respuesta)
    finally:
        client.close()

if __name__ == "__main__":
    main()
```

</details>

Con el servidor `llama-server.exe` activo en otra terminal y el entorno `.venv` activado (asegurándote de que `ingest.py` ya ha finalizado y cerrado Qdrant), ejecuta el asistente en consola:

```cmd
python src\retriever.py
```

### 7.1. Batería de pruebas ejecutadas y resultados empíricos

Para validar tanto la precisión extractiva sobre tablas densas como la capacidad de abstención ante preguntas fuera de alcance, se ejecutaron tres pruebas de control sobre el prototipo completo. La tabla siguiente recoge los resultados verificados en consola.

| Prueba ejecutada | Comportamiento de recuperación (RRF `Top-K = 5`) | Resultado generado por `Qwen3-8B` |
| :--- | :--- | :--- |
| **Terapias dirigidas (`IDH1` y `FGFR2`)** | Recuperó secciones `4.1`, `6.3` (#2 con `0.7` y #3 con `0.375`), `4.2` y `3.4`. | Identificó **ivosidenib** (ensayo ClarIDHy; FDA y EMA según Consenso 2026) y **pemigatinib**, **futibatinib** (FDA y EMA) e **infigratinib** (solo FDA), citando la sección `6.3`. |
| **Sintomatología de obstrucción biliar** | Recuperó secciones `1.2`, `3.2` y `3.1` (#4 con `0.3611`). | Enumeró **ictericia**, **coluria**, **acolia** y **prurito**, citando con exactitud la sección `3.1. Presentación clínica y síntomas`. |
| **Pregunta trampa fuera de dominio** (ibuprofeno y cáncer de pulmón) | RRF devolvió 5 fragmentos por posición relativa (secciones `9.2`, `9.3` y `5.2`, cerrando en `0.2909`). | Obedeció el *System Prompt* y se abstuvo literalmente: *"No dispongo de esa información en la documentación."* |

La prueba fuera de dominio evidencia un aspecto arquitectónico clave: dado que la fusión RRF puntúa según la posición relativa en los rankings denso y disperso, Qdrant siempre devolverá `Top-K` fragmentos aunque la consulta sea ajena al corpus. El control en la capa de generación evita la alucinación en este prototipo, y justifica la incorporación posterior de un Router Semántico ligero en CPU que filtre estas peticiones antes de consumir tiempo de GPU.

### 7.2. Consideración sobre el límite de contexto bajo concurrencia

Con la configuración `llama-server` de `--parallel 4 -c 8192`, cada *slot* simultáneo dispone de `n_ctx_slot = 2048` tokens. Si se recuperan `Top-K = 5` fragmentos cercanos a los 1.000 tokens, el contexto enviado puede superar la ventana asignada a un *slot* individual. Por ello, durante las pruebas de concurrencia en la siguiente fase será necesario ajustar `Top-K` (entre 3 y 5), reducir `--parallel` a `2` o ampliar el parámetro `-c` si la VRAM disponible (~967 MiB libres) lo permite.

## 8. Lista de Verificación para Reproducción y Estado Actual del Desarrollo

Para replicar el entorno desde cero en otro equipo Windows 11 con GPU compatible y sin permisos de administrador, los integrantes del equipo deben seguir esta secuencia de comprobación:

1. Descomprimir los binarios de `llama.cpp` (CUDA 12.4) y las bibliotecas `cudart`, verificar la GPU con `llama-server --list-devices` y descargar `Qwen3-8B-Q4_K_M.gguf` en `models\`.
2. Arrancar `llama-server.exe` en `127.0.0.1:8080` con `-ngl 99 -fa on --parallel 4 -c 8192 --reasoning-budget 0` y una clave en `--api-key`, comprobando la ocupación de VRAM con `nvidia-smi`.
3. Si se requiere acceso externo desde redes restringidas, autenticar `devtunnel user login -g` y abrir el túnel HTTPS con `devtunnel host -p 8080 --allow-anonymous`.
4. Crear la estructura `rag_bge_m3\{data\raw,data\processed,qdrant_storage,src}`, instalar Python 3.12 con `--scope user`, activar `.venv` e instalar `qdrant-client`, `FlagEmbedding`, `langchain-text-splitters` y `httpx` (o `pip install -r requirements.txt`).
5. Rellenar `src\test_bge_m3.py` y ejecutar `python src\test_bge_m3.py` para validar la carga de `BAAI/bge-m3` en CPU (`device="cpu"`, `use_fp16=False`) confirmando **0,00 MB de VRAM** en PyTorch.
6. Solicitar `Base_de_Conocimiento_Unificada.md` por el canal privado del equipo, copiarlo en `data\raw\`, rellenar `src\ingest.py` y ejecutar `python src\ingest.py` (asegurándose de que ningún otro proceso bloquee `qdrant_storage\`), verificando la indexación de los 84 *chunks*.
7. Rellenar `src\retriever.py` (verificando que `API_KEY` coincida con la de `llama-server`) y ejecutar `python src\retriever.py` con consultas clínicas y preguntas fuera de dominio para confirmar la recuperación híbrida y la abstención controlada.

### Hoja de ruta abierta hacia la integración en FastAPI

Este documento cierra la validación del **prototipo modular en consola (Paso 13 de la bitácora)**. Quedan abiertos para la siguiente fase de desarrollo los hitos de integración en producción: construir el servidor web `app.py` en FastAPI cargando `BAAI/bge-m3` y Qdrant una sola vez en memoria con *streaming* hacia una interfaz en HTML/JS puro; alinear la segmentación definitiva de cuatro niveles (`H1–H4`) y el `MarkdownTextSplitter` de 1.000 tokens con 150 de solapamiento; incorporar el Router Semántico ligero en CPU junto con el registro estadístico minimizado conforme al RGPD Art. 9; redirigir `devtunnel.exe` hacia FastAPI; y validar el conjunto completo con una batería de 15 a 20 consultas clínicas de control.

