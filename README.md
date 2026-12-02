# Asistente documental clínico — TFG

Proyecto de fin de grado con vocación de aplicación real en una asociación del ámbito sanitario: un asistente que responde preguntas **exclusivamente desde la documentación interna** de la asociación y, en paralelo, recoge datos minimizados para estadísticas de consultas.

> **Estado actual:** fase de diseño. Todavía no hay código implementado.

---

## Alcance de este repositorio

Este repositorio público contiene únicamente el resumen del proyecto, la hoja de ruta y el material que se decida publicar.

**No forma parte de este repositorio:**

- El corpus documental real de la asociación.
- Datos de pacientes o cualquier identificador personal.
- La documentación interna completa del TFG.

La documentación ampliada se mantiene fuera del repositorio público para evitar publicar material sensible o sujeto a confidencialidad.

---

## Objetivo del proyecto

Construir un sistema que:

1. Responda a pacientes con **trazabilidad clínica**: documento, versión, sección/página y abstención segura cuando la respuesta no consta en la documentación.
2. Respete la **jerarquía de fuentes**: protocolos vigentes > casos prácticos > históricos de preguntas.
3. Capture para estadísticas solo `provincia`, `sexo`, `edad` (por tramos), `antecedentes clínicos` y `motivo de consulta`, sin identificadores directos ni municipio (RGPD Art. 9).
4. Separe claramente **información documental** de **consejo médico**: no diagnosticar, no prescribir y derivar urgencias.

Volumen estimado del corpus: **~1.000 páginas** en PDF/Word, con actualizaciones puntuales ~1 vez al trimestre.

---

## Decisiones arquitectónicas tomadas hasta ahora

| Decisión | Estado | Motivo |
| --- | --- | --- |
| Descartar *fine-tuning* para inyectar conocimiento | Cerrada | No garantiza fidelidad ni citas; cada cambio obligaría a reentrenar. |
| Descartar inyección directa de todo el contexto | Cerrada | ~500k–800k tokens por turno; coste, latencia y *lost in the middle*. |
| Descartar *GraphRAG* como arquitectura base | Cerrada | Complejidad innecesaria para ~1.000 páginas y dilución de matices clínicos. **Matizada (2026-12):** el informe *"Router semántico vs Rag híbrido - Comparativa"* propone usar *GraphRAG* como **ruta** del *router semántico*, no como arquitectura base. |
| *GraphRAG* como **ruta** del *router semántico* (`RAG Híbrido` ↔ *GraphRAG*) | Candidata | Propuesta en el informe comparativo: el *router* enruta consultas puntuales/literales a RAG Híbrido y consultas relacionales/transversales a *GraphRAG*. Sólo se activa el coste de *GraphRAG* cuando la consulta lo requiere. |
| RAG híbrido (`BM25` + *embeddings*) + *reranking* | Candidata principal | Similitud semántica + términos exactos + reordenación antes del LLM. |
| Metadatos obligatorios por fragmento | Cerrada | `tipo_documento`, `fecha_vigencia`, `version`, `sección`, `página`. |
| Capa agéntica **acotada** | Cerrada | Solo para decidir entre responder desde RAG o capturar datos estructurados. |
| Enfoque A / B / C de infraestructura | **Abierta** | Falta definir coste objetivo y si el despliegue será cloud UE, *on-premise* o híbrido. |

Material relacionado: [*Router semántico vs Rag híbrido - Comparativa.pdf*](Router%20sem%C3%A1ntico%20vs%20Rag%20h%C3%ADbrido%20-%20Comparativa.pdf) — informe técnico de la propuesta de *Router Semántico* + RAG Híbrido + *GraphRAG*.

Las decisiones se registran aquí de forma resumida. El análisis técnico completo no se publica en este repositorio.

---

## Hoja de ruta de estudio

El orden no es arbitrario: en RAG clínico el techo de precisión lo ponen los datos y la recuperación, no el LLM ni el *prompt*.

| Bloque | Estado | Contenido |
| --- | --- | --- |
| 0. Anatomía del sistema | ✅ Completado | Flujo *offline* de ingesta vs. flujo *online* de consulta. |
| 1. Ingesta, jerarquía y *chunking* | ⏭️ Siguiente | PDF/Word → Markdown estructurado → fragmentos con contexto. |
| 2. Búsqueda híbrida + *reranking* | ⏳ Pendiente | `BM25`, *embeddings*, fusión RRF y *cross-encoder*. |
| 3. Generación y control | ⏳ Pendiente | Orquestación dual, citas verificables y *guardrails*. |
| 4. Evaluación cuantitativa | ⏳ Pendiente | Evaluar recuperación y generación por separado + *Golden Dataset*. |

---

## Bitácora de avances

Registro cronológico de pasos. Cada entrada debe indicar **qué se decidió**, **por qué** y **qué queda abierto**.

### Paso 1 — Encuadre del problema

- Definido el dominio: asociación del ámbito sanitario, gestión de consultas de pacientes.
- Identificados los dos productos simultáneos: respuesta documental + estadísticas.
- Estimado el corpus en ~1.000 páginas con formatos PDF y `.docx`.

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

---

## Cómo mantener este README

- No borrar entradas de la bitácora: el TFG también se defiende con el proceso.
- Cada sesión nueva añade una entrada corta con el formato `Paso N — Título`.
- Cuando se cierre una decisión abierta, moverla en la tabla de "Abierta" a "Cerrada" y añadir el motivo en la bitácora.
- No incluir en este repositorio datos de pacientes, documentos reales de la asociación ni identificadores personales.
- Antes de escribir código de implementación, conviene tener el diseño interno en estado `APROBADO`.

---

## Próximo hito

Desarrollar el **Bloque 1: ingesta y jerarquía documental**: convertir un protocolo de ejemplo en Markdown con metadatos y diseñar el *chunking* estructural que conserve títulos de sección y tablas completas. Después, cerrar la decisión A/B/C antes de tocar dependencias o servicios.

Con el visto bueno de la decisión, incorporar el **Router Semántico** propuesto en el informe comparativo como parte del diseño de recuperación (Bloque 2): RAG Híbrido para consultas puntuales y *GraphRAG* como ruta para consultas relacionales.
