"""
Backend mínimo para la interfaz web del asistente clínico documental.

Qué hace:
- Sirve la interfaz estática desde /web.
- Expone GET /api/health para comprobación de estado.
- Expone POST /api/chat para recibir consultas desde la UI y retransmitir
  la respuesta de llama-server en streaming SSE (compatible con web/js/api.js).

Nota:
- Esta versión conecta la interfaz con el modelo (llama-server) de forma funcional.
- No implementa todavía recuperación RAG (Qdrant + bge-m3). Para RAG completo,
  hay que añadir la recuperación de fragmentos antes de llamar al modelo.
"""

from __future__ import annotations

import json
import os
from typing import Any, AsyncGenerator

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

# ---------------------------------------------------------------------------
# Configuración (ajustable por variables de entorno)
# ---------------------------------------------------------------------------
LLAMA_SERVER_URL = os.getenv("LLAMA_SERVER_URL", "http://127.0.0.1:8080/v1/chat/completions").rstrip("/")
LLAMA_API_KEY = os.getenv("LLAMA_API_KEY", "sk-local-dev")
MODEL_NAME = os.getenv("MODEL_NAME", "qwen3-8b")
REQUEST_TIMEOUT_SECONDS = float(os.getenv("REQUEST_TIMEOUT_SECONDS", "120"))

SYSTEM_PROMPT = os.getenv(
    "SYSTEM_PROMPT",
    (
        "Eres un asistente clínico documental especializado en colangiocarcinoma y tumores de vías biliares. "
        "Responde en español, con lenguaje claro, prudente y profesional. "
        "Basa tus respuestas en la información disponible y no inventes datos clínicos. "
        "Si no dispones de información suficiente para responder con seguridad, indícalo explícitamente. "
        "Cuando corresponda, recuerda que la información es orientativa y no sustituye la valoración de un profesional sanitario."
    ),
)

app = FastAPI(title="Clinical Document Assistant API", version="0.1.0")

# CORS permisivo para desarrollo local (mismo origen no lo necesita, pero ayuda en pruebas).
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict[str, Any]:
    """Comprobación simple de estado para la UI."""
    return {"ok": True, "service": "clinical-document-assistant", "rag_enabled": False}


def _normalize_history(raw_history: Any) -> list[dict[str, str]]:
    """Valida y normaliza el historial recibido desde la UI."""
    if not isinstance(raw_history, list):
        return []

    normalized: list[dict[str, str]] = []
    for item in raw_history[-12:]:  # límite defensivo
        if not isinstance(item, dict):
            continue
        role = item.get("role")
        content = item.get("content")
        if role in ("user", "assistant") and isinstance(content, str) and content.strip():
            normalized.append({"role": role, "content": content.strip()})
    return normalized


def _build_messages(message: str, history: list[dict[str, str]]) -> list[dict[str, str]]:
    """Construye la lista de mensajes para llama-server (formato OpenAI-compatible)."""
    messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages.extend(history)
    messages.append({"role": "user", "content": message})
    return messages


async def _stream_llama(messages: list[dict[str, str]]) -> AsyncGenerator[str, None]:
    """Llama a llama-server en streaming y reenvía eventos SSE a la UI."""
    payload = {
        "model": MODEL_NAME,
        "messages": messages,
        "stream": True,
        "temperature": 0.2,
        # Ajustes conservadores para respuestas clínicas.
        "top_p": 0.9,
    }

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {LLAMA_API_KEY}",
    }

    timeout = httpx.Timeout(REQUEST_TIMEOUT_SECONDS, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        async with client.stream("POST", LLAMA_SERVER_URL, json=payload, headers=headers) as response:
            if response.status_code >= 400:
                error_body = await response.aread()
                detail = error_body.decode("utf-8", errors="replace")[:500]
                raise HTTPException(
                    status_code=502,
                    detail=f"Error de llama-server ({response.status_code}): {detail}",
                )

            async for line in response.aiter_lines():
                if not line:
                    continue

                # llama-server suele responder en formato SSE: "data: {...}"
                if line.startswith("data:"):
                    data = line[5:].strip()
                    if data == "[DONE]":
                        yield "data: [DONE]\n\n"
                        return

                    # Reenviamos el chunk tal cual (la UI soporta formato OpenAI/llama.cpp).
                    yield f"data: {data}\n\n"
                else:
                    # Fallback por si llega JSON/NDJSON sin prefijo data:
                    # intentamos normalizar a SSE.
                    try:
                        json.loads(line)
                        yield f"data: {line}\n\n"
                    except Exception:
                        # Texto plano: lo empaquetamos como delta JSON.
                        payload_text = json.dumps({"delta": line}, ensure_ascii=False)
                        yield f"data: {payload_text}\n\n"

    # Señal de fin por si el upstream cerró sin [DONE].
    yield "data: [DONE]\n\n"


@app.post("/api/chat")
async def chat(request: Request) -> StreamingResponse:
    """Endpoint principal de chat (streaming SSE)."""
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="JSON inválido en la petición.")

    message = body.get("message")
    if not isinstance(message, str) or not message.strip():
        raise HTTPException(status_code=400, detail="El campo 'message' es obligatorio.")

    history = _normalize_history(body.get("history", []))
    messages = _build_messages(message.strip(), history)

    return StreamingResponse(
        _stream_llama(messages),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# Servir la interfaz web (al final para no pisar /api/*).
app.mount("/", StaticFiles(directory="web", html=True), name="web")
