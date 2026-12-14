# Guía Técnica de Modelos de Lenguaje Locales: Clasificación, Cuantización y Arquitectura

El término general correcto para referirse a estos sistemas es **LLM** (*Large Language Model* o Modelo Extenso de Lenguaje). Sin embargo, al documentar nuestro entorno de ejecución privado para el proyecto, necesitamos emplear denominaciones técnicas más precisas. En esta guía organizamos dicha terminología en cuatro niveles complementarios: la clasificación por tamaño y arquitectura del modelo, la optimización mediante cuantización en formato GGUF, los límites prácticos de la ventana de contexto y la arquitectura completa de nuestro entorno de inferencia local.

## 1. Clasificación por tamaño y especialización: Modelos Pequeños de Lenguaje (SLM)

Aunque pertenecen a la familia de los LLM, en la industria actual denominamos **SLM (*Small Language Model* o Modelos Pequeños de Lenguaje)** a los modelos de entre **1B y 10B de parámetros** (como los modelos de 7B, 8B y 9B). Están diseñados específicamente para ejecutarse en hardware local de consumo o estaciones de trabajo sin necesidad de recurrir a centros de datos.

### 1.1 Rangos orientativos según la función

La elección del tamaño adecuado depende directamente de la tarea que deseemos resolver, aunque la calidad del entrenamiento importa tanto como el volumen de parámetros. Como regla general, **lo óptimo es utilizar el modelo más pequeño capaz de resolver la tarea con la fiabilidad necesaria**, ya que reduce el consumo de recursos y ofrece respuestas más rápidas.

| Tamaño aprox. | Funciones óptimas | Ventajas y uso típico |
| :--- | :--- | :--- |
| **Menos de 3B** (1B – 3B) | Clasificación sencilla, extracción de datos simples, autocompletado, resumen muy básico. | Muy rápidos, ideales para móviles, navegadores o dispositivos locales con poca memoria. |
| **7B – 14B** | Chat general fluido, resúmenes buenos, redacción, traducción, atención al cliente, RAG (búsqueda de respuestas en documentación propia) y código sencillo. | Es el **punto dulce** para ejecutar en local en una estación de trabajo o desplegar en servidor con gran rendimiento. |
| **30B – 70B** | Programación avanzada, análisis complejos, seguimiento estricto de instrucciones largas, razonamiento lógico y tareas empresariales críticas. | Muy cercanos a los modelos punteros en casi todo, pero con menor coste y mayor control si se alojan en privado. |
| **Más de 100B** o modelos Extensos (*MoE*) | Investigación, matemáticas difíciles, arquitectura de software compleja, escritura muy creativa o problemas con muchos pasos y ambigüedad. | Máxima capacidad general, normalmente usados vía API en la nube por su alto requisito de hardware. |

### 1.2 Matices que modifican la regla del tamaño

Existen dos factores de diseño y entrenamiento que permiten superar las limitaciones habituales de los rangos anteriores:

* **Modelos especializados o ajustados (*fine-tuning*):** Un modelo de **7B u 8B** entrenado específicamente para una tarea concreta (como extraer datos de facturas o generar consultas SQL) suele superar en precisión a un modelo generalista mucho más grande y costoso.
* **Arquitecturas MoE (*Mixture of Experts*):** Algunos modelos cuentan con una gran cantidad de parámetros totales (por ejemplo, 70B o más), pero solo activan una pequeña fracción (como 3B o 12B) para procesar cada palabra. Este enfoque combina **inteligencia de modelo grande con velocidad de modelo pequeño**. *(Nota: en modelos cerrados como GPT-4o, Claude o Gemini, las empresas no siempre confirman oficialmente la arquitectura exacta de cada versión, aunque es público que varias familias modernas emplean enfoques MoE).*

### 1.3 Cómo identificar una arquitectura Mixture of Experts (MoE)

Podemos distinguir una arquitectura MoE con facilidad revisando el nombre del modelo, su ficha técnica o su archivo de configuración, ya que los creadores suelen indicar explícitamente dos cifras de parámetros en lugar de una:

* **En el nombre del modelo:** Muchos modelos MoE incluyen pistas directas en su nomenclatura para diferenciar los parámetros totales de los activos en cada paso:
  * **Formato «Total - Activos»:** Nombres como `Qwen3-235B-A22B`, donde la **A** indica *Active parameters* (235B parámetros totales, pero solo 22B activos por token).
  * **Formato «Expertos × Tamaño»:** Nomenclaturas con multiplicación, como el clásico `Mixtral-8x7B` (8 expertos de 7B cada uno).
  * **La palabra «MoE»:** Modelos más pequeños la incorporan de forma explícita, como `Qwen1.5-MoE-A2.7B`.
* **En la ficha del modelo (*Model Card*):** En plataformas como Hugging Face, Ollama o la documentación oficial, la presencia de dos cifras —*Total Parameters* (parámetros totales) y *Activated Parameters* (parámetros activos por token)— confirma que se trata de un MoE. Asimismo, el apartado de arquitectura mencionará una red de enrutamiento (*router* o *gating network*) y un número determinado de expertos (por ejemplo, *64 experts, top-8 active*).
* **En el archivo `config.json`:** Al inspeccionar el repositorio original del modelo en Hugging Face o sus archivos descargados, los modelos MoE incluyen claves técnicas específicas como `"num_local_experts"` o `"num_experts"` (número total de expertos), `"num_experts_per_tok"` (expertos activados por cada palabra generada) y `"router_aux_loss_coef"` (parámetro propio del enrutador de expertos).
* **Por su comportamiento en ejecución (Memoria frente a Velocidad):** En la práctica, un modelo MoE se delata por una combinación característica: **ocupa mucha memoria RAM/VRAM para cargarse** (ya que debe almacenar todos sus parámetros totales), pero **genera texto muy rápido** (porque solo realiza cálculos con los parámetros activos).

## 2. Optimización de archivos: Cuantización y formato GGUF

En estaciones de trabajo locales con recursos acotados no descargamos modelos originales en bruto —cuyo peso ronda los 15–18 GB en precisión de 16 bits—, sino un **modelo cuantizado a 4 bits (`Q4_K_M`)** empaquetado en formato **GGUF**. Esto implica que sus pesos matemáticos han sido comprimidos para poder alojarse en tarjetas gráficas con **8 GB de VRAM**.

### 2.1 Anatomía de la nomenclatura del archivo

Los nombres de los archivos preparados para inferencia local condensan información clave sobre su entrenamiento, nivel de compresión y compatibilidad:

* **`it` / `Instruct`:** Indica que el modelo ha sido ajustado para seguir instrucciones y mantener conversaciones, en lugar de limitarse a completar texto.
* **`Q4_K_M`:** Representa una cuantización a 4 bits de calidad media-alta. Es el formato estándar que adoptamos porque reduce el peso del modelo a menos de la mitad con una pérdida de inteligencia casi imperceptible.
* **`.gguf`:** Es el formato de archivo diseñado para ejecutarse en local mediante herramientas como `llama.cpp`, Ollama o LM Studio.

### 2.2 Cálculo del peso en disco y estimación de memoria VRAM

Calculamos el peso de un modelo cuantizado multiplicando el número de parámetros por el peso en bytes de cada parámetro según su nivel de cuantización, y sumando después un margen adicional para la memoria de trabajo (*KV Cache*) y la sobrecarga del motor de ejecución.

#### Peso del archivo en disco (Q4_K_M frente a FP16)

Cada parámetro equivale a un número. En el formato **Q4_K_M**, la mayoría de los parámetros se comprimen a **4 bits** (**0,5 bytes**), aunque algunas capas importantes se conservan a 6 u 8 bits para no perder capacidad de razonamiento. Por ello, la media real de `Q4_K_M` se sitúa en torno a **4,8 bits (0,6 bytes) por parámetro** *(en comparación, un modelo sin comprimir a 16 bits o FP16 ocupa 2 bytes por parámetro)*.

Aplicando esta regla práctica a dos modelos de referencia:

* **Llama 3.1 (8B):** Alrededor de **4,9 GB** en `Q4_K_M` (frente a **16 GB** en formato FP16 sin comprimir).
* **Gemma 2 (9B):** Con aproximadamente **9,24 mil millones de parámetros**, ocupa alrededor de **5,8 GB** en `Q4_K_M` (frente a **18,5 GB** en formato FP16).

#### Memoria VRAM requerida en ejecución

Al cargar el modelo en la tarjeta gráfica o en la memoria RAM para utilizarlo, nuestro sistema necesita espacio adicional más allá del tamaño del archivo en disco:

* **Los pesos del modelo:** El tamaño exacto del archivo `.gguf` (~4,9 GB o ~5,8 GB en los ejemplos anteriores).
* **La caché de contexto (*KV Cache*):** La memoria temporal que almacena la conversación actual y los documentos proporcionados; cuanto más extenso sea el texto o mayor la concurrencia, mayor será el consumo de memoria.
* **Sobrecarga del programa (*overhead*):** Entre **0,5 GB y 1 GB** que reserva el motor de inferencia para ejecutar los cálculos.

Como regla rápida para verificar si un modelo cabe en la tarjeta gráfica en un uso normal, sumamos **entre 1,5 GB y 2 GB adicionales** al peso del archivo `.gguf` (cifra que aumenta significativamente si habilitamos contextos extensos o múltiples hilos en paralelo).

### 2.3 Comparativa práctica de referencia en Q4_K_M: Gemma 2 9B vs. Llama 3.1 8B

Para ilustrar cómo se traducen estos parámetros técnicos en la práctica, la siguiente tabla compara dos modelos densos de referencia en formato `Q4_K_M`:

| Característica | Gemma-2-9b-it (Q4_K_M) | Meta-Llama-3.1-8B-Instruct (Q4_K_M) |
| :--- | :--- | :--- |
| **Arquitectura** | Densa (9B parámetros activos) | Densa (8B parámetros activos) |
| **Peso aprox. en disco / VRAM** | ~5,8 GB (requiere unos 7–8 GB libres con contexto) | ~4,9 GB (requiere unos 6–7 GB libres con contexto) |
| **Ventana de contexto** | 8.192 tokens (más limitada para textos muy largos) | Hasta 128.000 tokens (excelente para documentos largos) |
| **Puntos fuertes** | Muy buena capacidad de razonamiento, redacción natural y gran rendimiento en español para su tamaño. | Más rápido, menor consumo de memoria, muy bueno siguiendo formatos estructurados (JSON) y uso de herramientas. |

Según estas referencias, [Gemma-2-9b-it](https://huggingface.co/bartowski/gemma-2-9b-it-GGUF) destacaba por su redacción y desempeño en español, mientras que [Meta-Llama-3.1-8B-Instruct](https://huggingface.co/meta-llama/Llama-3.1-8B-Instruct) sobresalía por velocidad y ventana de contexto.

> **Nota de evolución del proyecto:** Empleamos `Gemma-2-9b-it` y `Meta-Llama-3.1-8B-Instruct` como referencias iniciales para dimensionar el consumo de VRAM. En la fase definitiva de nuestro sistema RAG clínico descartamos ambos modelos en favor de **`Qwen3-8B` (`Q4_K_M`)** por su menor tasa de alucinaciones y mejor equilibrio para concurrencia en 8 GB de VRAM (véase [04-seleccion-modelo-qwen3-8b.md](04-seleccion-modelo-qwen3-8b.md)).

## 3. Capacidad de memoria: Ventana de contexto y límites en hardware local

La ventana de contexto determina la cantidad máxima de texto (medida en tokens) que el modelo puede mantener activa de forma simultánea durante una sesión. Aunque las especificaciones teóricas pueden ser muy amplias, la memoria física del equipo impone restricciones estrictas.

### 3.1 Dónde consultar la ventana de contexto oficial

Podemos verificar el valor exacto de la ventana de contexto de un modelo por tres vías principales:

* **En la ficha del modelo (*Model Card*):** En plataformas como Hugging Face, Ollama o LM Studio suele figurar en las especificaciones técnicas como *Context Length* o *Max Tokens*.
* **En el archivo `config.json`:** En los archivos originales del modelo aparece bajo la etiqueta `"max_position_embeddings"` (con un valor de `8192` en Gemma 2 y `131072` en Llama 3.1, equivalentes a 8.192 y 128.000 tokens respectivamente).
* **En los metadatos del `.gguf`:** Herramientas como LM Studio, Ollama o `llama.cpp` leen este parámetro directamente desde la cabecera del archivo `.gguf` (bajo la clave `context_length`).

### 3.2 El cuello de botella de la KV Cache en local

Aunque modelos modernos soporten teóricamente ventanas de 128.000 tokens o más, **en la práctica la memoria VRAM limita cuánto contexto podemos utilizar realmente**. Intentar rellenar 128k tokens en un equipo local provoca que la *KV Cache* se dispare y consuma decenas de gigabytes de VRAM adicionales. Por esta razón, en despliegues locales acotamos el contexto por defecto a **4.096 u 8.192 tokens**.

## 4. Arquitectura de nuestro sistema: Entorno de Inferencia Local

Al documentar el conjunto completo de herramientas que desplegamos para ejecutar e integrar nuestro asistente RAG clínico en local, el término técnico adecuado en ingeniería de software es **entorno de inferencia local** (*Local Inference Stack*).

Nuestro despliegue está diseñado específicamente para ejecutarse en **Windows 11 Education sin privilegios de administrador** (instalación íntegra en espacio de usuario) sobre una estación de trabajo equipada con un procesador **Intel Core Ultra 7 265 (20 núcleos)**, **36,5 GB de RAM libre** y una GPU **NVIDIA RTX A1000 con 8 GB de VRAM**.

Estructuramos nuestra solución separando la generación de texto en GPU de la capa de recuperación vectorial y servicio web en CPU/RAM:

* **Modelo de pesos abiertos (*Open-Weights Model*):** Utilizamos **`Qwen3-8B` cuantizado en `Q4_K_M`** en formato `.gguf` (~5 GB). Técnicamente preferimos el término *open-weights* frente a *open-source*, ya que se publican los parámetros entrenados para su uso libre aunque no siempre se liberen los datos de entrenamiento. Elegimos `Qwen3-8B` por su baja tasa de alucinación (4,8 % en el *leaderboard* de Vectara) y porque deja ~2,5 GB de VRAM libres para concurrencia.
* **Motor y servidor de inferencia (*Inference Engine & Server*):** Ejecutamos **`llama-server.exe`** (basado en `llama.cpp`) cargando el modelo íntegramente en la GPU (`-ngl 99`), activando *Flash Attention* (`-fa`) y fijando `--parallel 4 -c 8192` para atender hasta 3–4 consultas concurrentes sin desbordar los 8 GB de VRAM.
* **Capa de recuperación vectorial (CPU/RAM):** Calculamos los *embeddings* híbridos (densos y dispersos) con **`BAAI/bge-m3`** (~2,27 GB en RAM) y almacenamos los fragmentos de `Base_de_Conocimiento_Unificada.md` en **Qdrant en modo embebido** (`./storage/qdrant_db`), sin procesos externos ni contenedores Docker.
* **Backend e interfaz web (*Application & UI*):** Centralizamos la orquestación en un servidor **Python con FastAPI** (`app.py`) que expone una interfaz ligera en **HTML/JS puro** y retransmite las respuestas de `llama-server` mediante *streaming*.
