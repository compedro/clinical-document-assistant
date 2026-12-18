import { CONFIG } from "./config.js";

/**
 * Error de API con contexto adicional para la UI.
 */
export class ApiError extends Error {
  /**
   * @param {string} message - Mensaje legible para usuario/log.
   * @param {{status?: number, code?: string, cause?: unknown, details?: unknown}} [options]
   */
  constructor(message, options = {}) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/**
 * Construye una URL absoluta a partir de API_BASE_URL y un endpoint.
 * @param {string} endpoint
 * @returns {string}
 */
function buildUrl(endpoint) {
  const base = (CONFIG.API_BASE_URL || "").trim().replace(/\/+$/, "");
  const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  return `${base}${path}`;
}

/**
 * Crea una señal AbortSignal combinando timeout y señal externa.
 * @param {AbortSignal|undefined} externalSignal
 * @param {number} timeoutMs
 * @returns {{signal: AbortSignal, cleanup: () => void, didTimeout: () => boolean}}
 */
function createRequestSignal(externalSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  let timeoutId = null;

  const onAbort = () => {
    if (!controller.signal.aborted) {
      controller.abort(externalSignal?.reason);
    }
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onAbort();
    } else {
      externalSignal.addEventListener("abort", onAbort, { once: true });
    }
  }

  if (typeof timeoutMs === "number" && timeoutMs > 0) {
    timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort(new DOMException("Tiempo de espera agotado.", "TimeoutError"));
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onAbort);
      }
    },
  };
}

/**
 * Intenta extraer un mensaje de error legible desde una respuesta HTTP.
 * @param {Response} response
 * @returns {Promise<string|null>}
 */
async function readErrorMessage(response) {
  const contentType = response.headers.get("content-type") || "";

  try {
    if (contentType.includes("application/json")) {
      const data = await response.json();
      if (typeof data?.detail === "string") return data.detail;
      if (typeof data?.error === "string") return data.error;
      if (typeof data?.message === "string") return data.message;
      // FastAPI puede devolver detail como lista/objeto.
      if (Array.isArray(data?.detail) && data.detail.length > 0) {
        const first = data.detail[0];
        if (typeof first?.msg === "string") return first.msg;
      }
      return null;
    }

    const text = await response.text();
    const trimmed = text.trim();
    if (!trimmed) return null;
    // Evita volcar HTML completo en la UI.
    if (trimmed.startsWith("<") && trimmed.length > 200) return null;
    return trimmed.slice(0, 300);
  } catch {
    return null;
  }
}

/**
 * Comprueba el estado del backend (opcional).
 * @param {{signal?: AbortSignal, timeoutMs?: number}} [options]
 * @returns {Promise<{ok: boolean, status: number, data: any}>}
 */
export async function checkHealth(options = {}) {
  const { signal, cleanup, didTimeout } = createRequestSignal(
    options.signal,
    options.timeoutMs ?? 8000
  );

  try {
    const response = await fetch(buildUrl(CONFIG.ENDPOINTS.HEALTH), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });

    let data = null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      data = await response.json().catch(() => null);
    } else {
      data = await response.text().catch(() => null);
    }

    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    if (didTimeout()) {
      throw new ApiError("La comprobación de estado ha excedido el tiempo de espera.", {
        code: "TIMEOUT",
        cause: error,
      });
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError("Comprobación de estado cancelada.", { code: "ABORTED", cause: error });
    }
    throw new ApiError(CONFIG.NETWORK_ERROR_MESSAGE, { code: "NETWORK_ERROR", cause: error });
  } finally {
    cleanup();
  }
}

/**
 * Normaliza un fragmento de texto extraído del stream.
 * Acepta formatos comunes de OpenAI/llama.cpp/FastAPI.
 * @param {any} payload
 * @returns {{delta: string, done: boolean, sources: string[]|null, error: string|null, meta: any}}
 */
function parseStreamPayload(payload) {
  const result = { delta: "", done: false, sources: null, error: null, meta: null };

  if (payload == null) return result;

  // Si llega texto plano directamente.
  if (typeof payload === "string") {
    result.delta = payload;
    return result;
  }

  if (typeof payload !== "object") {
    return result;
  }

  // Error explícito del servidor.
  if (typeof payload.error === "string") {
    result.error = payload.error;
  } else if (payload.error && typeof payload.error.message === "string") {
    result.error = payload.error.message;
  }

  // Señal de fin.
  if (payload.done === true || payload.finish_reason === "stop" || payload.finished === true) {
    result.done = true;
  }

  // Fuentes/citas (opcional, para integraciones futuras).
  if (Array.isArray(payload.sources)) {
    result.sources = payload.sources.filter((s) => typeof s === "string" && s.trim());
  } else if (typeof payload.sources === "string" && payload.sources.trim()) {
    result.sources = [payload.sources.trim()];
  }

  // Metadatos opcionales (router, avisos, etc.).
  if (payload.meta && typeof payload.meta === "object") {
    result.meta = payload.meta;
  } else if (payload.warning || payload.domain || payload.urgency) {
    result.meta = {
      warning: payload.warning,
      domain: payload.domain,
      urgency: payload.urgency,
    };
  }

  // Formatos de delta de texto más comunes.
  if (typeof payload.delta === "string") {
    result.delta = payload.delta;
  } else if (payload.delta && typeof payload.delta.content === "string") {
    result.delta = payload.delta.content;
  } else if (typeof payload.token === "string") {
    result.delta = payload.token;
  } else if (typeof payload.content === "string") {
    result.delta = payload.content;
  } else if (typeof payload.text === "string") {
    result.delta = payload.text;
  } else if (typeof payload.response === "string") {
    // Fallback común (algunos servidores usan "response").
    result.delta = payload.response;
  } else if (Array.isArray(payload.choices) && payload.choices.length > 0) {
    // Compatibilidad con formato OpenAI / llama.cpp.
    const choice = payload.choices[0];
    const deltaContent = choice?.delta?.content;
    const messageContent = choice?.message?.content;
    if (typeof deltaContent === "string") {
      result.delta = deltaContent;
    } else if (typeof messageContent === "string") {
      result.delta = messageContent;
    }
    if (choice?.finish_reason) {
      result.done = true;
    }
  } else if (typeof payload.message === "string") {
    result.delta = payload.message;
  } else if (payload.message && typeof payload.message.content === "string") {
    // No streaming / formato completo.
    result.delta = payload.message.content;
    result.done = true;
  }

  return result;
}

/**
 * Procesa un bloque de líneas SSE (separadas por \n).
 * @param {string} block
 * @param {(payload:any)=>void} onPayload
 * @param {() => void} onDone
 */
function processSseBlock(block, onPayload, onDone) {
  // Un bloque SSE puede contener varias líneas "data:" y otros campos.
  const lines = block.split("\n");
  const dataLines = [];

  for (const line of lines) {
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
    // Se ignoran event:, id:, retry: por no ser necesarios en este cliente.
  }

  if (dataLines.length === 0) return;

  const data = dataLines.join("\n").trim();
  if (!data) return;

  if (data === "[DONE]") {
    onDone();
    return;
  }

  try {
    onPayload(JSON.parse(data));
  } catch {
    // Si no es JSON, se trata como texto plano.
    onPayload(data);
  }
}

/**
 * Envía una consulta al backend y procesa la respuesta en streaming.
 *
 * @param {object} params
 * @param {string} params.message - Mensaje actual del usuario.
 * @param {Array<{role: "user"|"assistant", content: string}>} [params.history] - Historial previo.
 * @param {AbortSignal} [params.signal] - Señal externa para cancelar.
 * @param {(delta: string) => void} [params.onDelta] - Callback por fragmento de texto.
 * @param {(meta: any) => void} [params.onMeta] - Callback de metadatos (sources, warning, etc.).
 * @param {() => void} [params.onDone] - Callback de finalización.
 * @returns {Promise<{text: string, sources: string[], meta: any}>}
 */
export async function streamChat({
  message,
  history = [],
  signal,
  onDelta,
  onMeta,
  onDone,
}) {
  const trimmedMessage = typeof message === "string" ? message.trim() : "";
  if (!trimmedMessage) {
    throw new ApiError("La consulta no puede estar vacía.", { code: "EMPTY_MESSAGE" });
  }

  const safeHistory = Array.isArray(history)
    ? history
        .filter(
          (item) =>
            item &&
            (item.role === "user" || item.role === "assistant") &&
            typeof item.content === "string" &&
            item.content.trim().length > 0
        )
        .slice(-CONFIG.MAX_HISTORY_MESSAGES)
        .map((item) => ({ role: item.role, content: item.content }))
    : [];

  const { signal: requestSignal, cleanup, didTimeout } = createRequestSignal(
    signal,
    CONFIG.REQUEST_TIMEOUT_MS
  );

  let fullText = "";
  let sources = [];
  let meta = null;
  let finished = false;

  const emitDone = () => {
    if (finished) return;
    finished = true;
    if (typeof onDone === "function") onDone();
  };

  const emitPayload = (payload) => {
    const parsed = parseStreamPayload(payload);

    if (parsed.error) {
      throw new ApiError(parsed.error, { code: "SERVER_ERROR" });
    }

    if (parsed.meta) {
      meta = { ...(meta || {}), ...parsed.meta };
      if (typeof onMeta === "function") onMeta(meta);
    }

    if (Array.isArray(parsed.sources) && parsed.sources.length > 0) {
      sources = parsed.sources;
      if (typeof onMeta === "function") onMeta({ ...(meta || {}), sources });
    }

    if (parsed.delta) {
      fullText += parsed.delta;
      if (typeof onDelta === "function") onDelta(parsed.delta, fullText);
    }

    if (parsed.done) {
      emitDone();
    }
  };

  try {
    const response = await fetch(buildUrl(CONFIG.ENDPOINTS.CHAT), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream, application/json, text/plain;q=0.9, */*;q=0.8",
      },
      body: JSON.stringify({
        message: trimmedMessage,
        history: safeHistory,
      }),
      signal: requestSignal,
    });

    if (!response.ok) {
      const serverMessage = await readErrorMessage(response);
      throw new ApiError(
        serverMessage || `${CONFIG.GENERIC_ERROR_MESSAGE} (HTTP ${response.status}).`,
        { status: response.status, code: "HTTP_ERROR" }
      );
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();

    // Respuesta JSON no-streaming.
    if (contentType.includes("application/json")) {
      const data = await response.json();
      emitPayload(data);
      emitDone();
      return { text: fullText, sources, meta };
    }

    // Respuesta en streaming (SSE, NDJSON o texto).
    if (!response.body) {
      const text = await response.text();
      if (text) {
        emitPayload(text);
      }
      emitDone();
      return { text: fullText, sources, meta };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // SSE: eventos separados por línea en blanco.
      if (contentType.includes("text/event-stream")) {
        let separatorIndex;
        // Soporta separadores \n\n y \r\n\r\n.
        while ((separatorIndex = buffer.search(/\r?\n\r?\n/)) !== -1) {
          const match = buffer.match(/\r?\n\r?\n/);
          const sepLength = match ? match[0].length : 2;
          const block = buffer.slice(0, separatorIndex);
          buffer = buffer.slice(separatorIndex + sepLength);
          processSseBlock(block, emitPayload, emitDone);
          if (finished) {
            try { await reader.cancel(); } catch { /* noop */ }
            break;
          }
        }
      } else {
        // NDJSON o texto chunked: procesar por líneas.
        let newlineIndex;
        while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newlineIndex).trim();
          buffer = buffer.slice(newlineIndex + 1);
          if (!line) continue;

          // Permite SSE accidental aunque el content-type no sea el esperado.
          if (line.startsWith("data:")) {
            processSseBlock(line, emitPayload, emitDone);
          } else {
            try {
              emitPayload(JSON.parse(line));
            } catch {
              // Línea de texto plano.
              emitPayload(line + "\n");
            }
          }

          if (finished) {
            try { await reader.cancel(); } catch { /* noop */ }
            break;
          }
        }
      }
    }

    // Procesar resto del buffer.
    buffer += decoder.decode();
    const remaining = buffer.trim();
    if (remaining && !finished) {
      if (contentType.includes("text/event-stream") || remaining.startsWith("data:")) {
        processSseBlock(remaining, emitPayload, emitDone);
      } else {
        try {
          emitPayload(JSON.parse(remaining));
        } catch {
          // Último fragmento de texto plano (sin salto de línea final).
          if (remaining) emitPayload(remaining);
        }
      }
    }

    emitDone();
    return { text: fullText, sources, meta };
  } catch (error) {
    if (finished && error instanceof ApiError && error.code === "SERVER_ERROR") {
      throw error;
    }

    if (didTimeout()) {
      throw new ApiError(
        "La consulta ha tardado demasiado en responder. El servidor puede estar ocupado; inténtalo de nuevo.",
        { code: "TIMEOUT", cause: error }
      );
    }

    if (error instanceof DOMException && error.name === "AbortError") {
      // Cancelación por el usuario: no se trata como error.
      throw new ApiError("Consulta cancelada por el usuario.", { code: "ABORTED", cause: error });
    }

    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(CONFIG.NETWORK_ERROR_MESSAGE, { code: "NETWORK_ERROR", cause: error });
  } finally {
    cleanup();
  }
}
