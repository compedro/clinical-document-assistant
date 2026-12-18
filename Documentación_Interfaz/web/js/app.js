import { CONFIG } from "./config.js";
import { ApiError, checkHealth, streamChat } from "./api.js";

/**
 * Aplicación principal de la interfaz de chat.
 * - Gestiona estado de conversación.
 * - Renderiza mensajes de forma segura (sin inyección HTML).
 * - Maneja streaming, cancelación, errores y controles de UI.
 */
const state = {
  messages: [], // { role: "user"|"assistant", content: string }
  isStreaming: false,
  activeController: null,
  activeAssistantMessageId: null,
};

/** Referencias a elementos del DOM (se inicializan en init). */
const els = {
  form: null,
  input: null,
  sendBtn: null,
  stopBtn: null,
  newChatBtn: null,
  messages: null,
  chatMain: null,
  charCount: null,
  counter: null,
  statusDot: null,
  statusText: null,
  srStatus: null,
  sidebar: null,
  sidebarToggle: null,
  sidebarOverlay: null,
  suggestions: null,
};

/* ------------------------------------------------------------
 * Utilidades generales
 * ------------------------------------------------------------ */

/** @param {string} value */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Genera un ID simple para mensajes del DOM. */
function createMessageId() {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** @param {Date} date */
function formatTime(date) {
  try {
    return new Intl.DateTimeFormat("es-ES", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return "";
  }
}

/** Desplaza el área de chat al final. */
function scrollToBottom({ force = false } = {}) {
  if (!CONFIG.AUTO_SCROLL || !els.chatMain) return;

  const container = els.chatMain;
  const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
  const isNearBottom = distanceFromBottom < 140;

  if (force || isNearBottom) {
    container.scrollTo({
      top: container.scrollHeight,
      behavior: force ? "smooth" : "auto",
    });
  }
}

/** Actualiza el estado visible de conexión/proceso. */
function setStatus(status, text) {
  if (els.statusDot) els.statusDot.dataset.status = status;
  if (els.statusText) els.statusText.textContent = text;
}

/** Mensaje para lectores de pantalla (anuncios discretos). */
function announce(text) {
  if (!els.srStatus) return;
  els.srStatus.textContent = "";
  window.setTimeout(() => {
    els.srStatus.textContent = text;
  }, 30);
}

/* ------------------------------------------------------------
 * Formateo seguro de contenido del asistente
 * ------------------------------------------------------------ */

/**
 * Extrae líneas de fuentes del texto.
 * Soporta "Fuentes: ..." y "Fuente: ...".
 * @param {string} text
 * @returns {{cleanText: string, sources: string[]}}
 */
function extractSources(text) {
  const lines = String(text).split(/\r?\n/);
  const contentLines = [];
  const sources = [];

  for (const line of lines) {
    const match = line.match(/^\s*(?:\*\*|__)?\s*Fuentes?\s*:\s*(?:\*\*|__)?\s*(.+?)\s*$/i);
    if (match) {
      // Permite múltiples fuentes separadas por ; | o ,
      const raw = match[1].trim();
      const parts = raw
        .split(/\s*(?:;|\||,(?=\s*[A-ZÁÉÍÓÚÑ0-9]))\s*/)
        .map((p) => p.replace(/\.$/, "").trim())
        .filter(Boolean);
      if (parts.length > 0) {
        sources.push(...parts);
      } else if (raw) {
        sources.push(raw);
      }
      // No añadimos la línea "Fuentes:" al cuerpo; se renderiza como etiquetas.
      continue;
    }
    contentLines.push(line);
  }

  // Elimina líneas vacías sobrantes al final.
  let cleanText = contentLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { cleanText, sources: [...new Set(sources)] };
}

/**
 * Convierte texto escapado con formato mínimo a HTML seguro.
 * Soporta: **negrita**, *cursiva*, listas (-, *, 1.), párrafos y saltos de línea.
 * IMPORTANTE: recibe texto ya escapado.
 * @param {string} escaped
 * @returns {string}
 */
function formatEscapedText(escaped) {
  // Negrita y cursiva (simple, sobre texto escapado).
  let formatted = escaped;
  formatted = formatted.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  formatted = formatted.replace(/__(.+?)__/g, "<strong>$1</strong>");
  formatted = formatted.replace(/(^|[^\*])\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, "$1<em>$2</em>");

  const lines = formatted.split(/\n/);
  const blocks = [];
  let listType = null; // "ul" | "ol"
  let listItems = [];

  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    const tag = listType;
    const cls = tag === "ul" ? "message__list message__list--ul" : "message__list message__list--ol";
    blocks.push(`<${tag} class="${cls}">${listItems.map((item) => `<li>${item}</li>`).join("")}</${tag}>`);
    listType = null;
    listItems = [];
  };

  const flushParagraph = (paragraphLines) => {
    if (paragraphLines.length === 0) return;
    const content = paragraphLines.join("<br>");
    if (content.trim()) {
      blocks.push(`<p class="message__text">${content}</p>`);
    }
  };

  let paragraphLines = [];

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);

    if (ulMatch) {
      flushParagraph(paragraphLines);
      paragraphLines = [];
      if (listType && listType !== "ul") flushList();
      listType = "ul";
      listItems.push(ulMatch[1]);
      continue;
    }

    if (olMatch) {
      flushParagraph(paragraphLines);
      paragraphLines = [];
      if (listType && listType !== "ol") flushList();
      listType = "ol";
      listItems.push(olMatch[1]);
      continue;
    }

    if (trimmed === "") {
      flushList();
      flushParagraph(paragraphLines);
      paragraphLines = [];
      continue;
    }

    flushList();
    paragraphLines.push(trimmed);
  }

  flushList();
  flushParagraph(paragraphLines);

  return blocks.join("");
}

/**
 * Renderiza el contenido del asistente como HTML seguro.
 * @param {string} text
 * @param {{streaming?: boolean}} [options]
 * @returns {string}
 */
function renderAssistantContent(text, options = {}) {
  const { cleanText, sources } = extractSources(text || "");
  const escaped = escapeHtml(cleanText);
  let html = formatEscapedText(escaped);

  // Si no hay contenido aún (estado "pensando"), mostrar indicador.
  if (!cleanText && options.streaming) {
    html = `
      <div class="typing-indicator" aria-label="Generando respuesta">
        <span class="typing-indicator__dot"></span>
        <span class="typing-indicator__dot"></span>
        <span class="typing-indicator__dot"></span>
      </div>
    `;
  } else if (!cleanText) {
    html = `<p class="message__text message__text--muted">Sin contenido en la respuesta.</p>`;
  }

  // Cursor de streaming al final del contenido.
  if (options.streaming && cleanText) {
    html += `<span class="stream-cursor" aria-hidden="true"></span>`;
  }

  // Fuentes.
  if (sources.length > 0) {
    const tags = sources
      .map((source) => `<li class="message__source-tag">${escapeHtml(source)}</li>`)
      .join("");
    html += `
      <div class="message__sources">
        <p class="message__sources-label">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
            <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/>
            <path d="M14 3v5h5"/>
          </svg>
          Fuentes
        </p>
        <ul class="message__sources-list">${tags}</ul>
      </div>
    `;
  }

  return html;
}

/**
 * Renderiza texto de usuario de forma segura.
 * @param {string} text
 * @returns {string}
 */
function renderUserContent(text) {
  return `<p class="message__text">${escapeHtml(text)}</p>`;
}

/* ------------------------------------------------------------
 * Renderizado de mensajes en el DOM
 * ------------------------------------------------------------ */

function getAvatarSvg(role) {
  if (role === "user") {
    return `
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
        <path d="M20 21a8 8 0 0 0-16 0"/>
        <circle cx="12" cy="8" r="4"/>
      </svg>`;
  }
  return `
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
      <path d="M12 3v18M3 12h18" stroke-linecap="round"/>
      <circle cx="12" cy="12" r="7.5" opacity=".75"/>
    </svg>`;
}

function getRoleLabel(role) {
  return role === "user" ? "Tú" : "Asistente clínico documental";
}

/**
 * Crea un elemento de mensaje y lo añade al chat.
 * @param {{role:"user"|"assistant", content:string, streaming?:boolean, id?:string}} options
 * @returns {HTMLElement}
 */
function appendMessage({ role, content, streaming = false, id }) {
  const messageId = id || createMessageId();
  const article = document.createElement("article");
  article.className = `message message--${role}`;
  article.dataset.messageId = messageId;

  const avatar = document.createElement("div");
  avatar.className = "message__avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.innerHTML = getAvatarSvg(role);

  const contentWrap = document.createElement("div");
  contentWrap.className = "message__content";

  const roleLabel = document.createElement("p");
  roleLabel.className = "message__role";
  roleLabel.textContent = getRoleLabel(role);

  const bubble = document.createElement("div");
  bubble.className = "message__bubble";

  if (role === "assistant") {
    bubble.innerHTML = renderAssistantContent(content, { streaming });
  } else {
    bubble.innerHTML = renderUserContent(content);
  }

  contentWrap.appendChild(roleLabel);
  contentWrap.appendChild(bubble);

  // Hora (opcional).
  if (CONFIG.SHOW_TIMESTAMPS) {
    const meta = document.createElement("div");
    meta.className = "message__meta";
    const time = document.createElement("time");
    const now = new Date();
    time.dateTime = now.toISOString();
    time.textContent = formatTime(now);
    meta.appendChild(time);
    contentWrap.appendChild(meta);
  }

  article.appendChild(avatar);
  article.appendChild(contentWrap);

  els.messages.appendChild(article);
  scrollToBottom({ force: true });

  return article;
}

/**
 * Actualiza el contenido de un mensaje del asistente existente.
 * @param {string} messageId
 * @param {string} content
 * @param {{streaming?: boolean}} [options]
 */
function updateAssistantMessage(messageId, content, options = {}) {
  const article = els.messages.querySelector(`[data-message-id="${messageId}"]`);
  if (!article) return;
  const bubble = article.querySelector(".message__bubble");
  if (!bubble) return;
  bubble.innerHTML = renderAssistantContent(content, { streaming: Boolean(options.streaming) });
}

/**
 * Convierte un mensaje del asistente en estado de error.
 * @param {string} messageId
 * @param {string} errorText
 * @param {{onRetry?: () => void}} [options]
 */
function markMessageAsError(messageId, errorText, options = {}) {
  const article = els.messages.querySelector(`[data-message-id="${messageId}"]`);
  if (!article) return;

  article.classList.add("message--error");
  const bubble = article.querySelector(".message__bubble");
  if (!bubble) return;

  bubble.innerHTML = `
    <p class="message__error-text">${escapeHtml(errorText)}</p>
  `;

  if (typeof options.onRetry === "function") {
    const retryWrap = document.createElement("div");
    retryWrap.className = "message__retry";
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn btn--secondary";
    retryBtn.textContent = "Reintentar consulta";
    retryBtn.addEventListener("click", options.onRetry, { once: true });
    retryWrap.appendChild(retryBtn);
    bubble.appendChild(retryWrap);
  }
}

/* ------------------------------------------------------------
 * Control de UI
 * ------------------------------------------------------------ */

function setStreamingUi(isStreaming) {
  state.isStreaming = isStreaming;

  if (els.sendBtn) {
    els.sendBtn.disabled = isStreaming;
    els.sendBtn.setAttribute("aria-busy", String(isStreaming));
  }

  if (els.stopBtn) {
    els.stopBtn.hidden = !isStreaming;
  }

  if (els.input) {
    els.input.disabled = isStreaming;
  }

  // Deshabilitar sugerencias durante streaming para evitar solapamientos.
  const suggestionBtns = els.suggestions?.querySelectorAll(".suggestion-btn") || [];
  suggestionBtns.forEach((btn) => {
    btn.disabled = isStreaming;
  });

  if (isStreaming) {
    setStatus("loading", "Generando respuesta...");
  } else {
    setStatus("ready", "Listo para consultar");
  }
}

function updateCharCounter() {
  if (!els.input || !els.charCount || !els.counter) return;
  const length = els.input.value.length;
  const max = CONFIG.MAX_MESSAGE_LENGTH;
  els.charCount.textContent = String(length);

  els.counter.classList.toggle("is-near-limit", length >= max * 0.9 && length < max);
  els.counter.classList.toggle("is-at-limit", length >= max);
}

function autoResizeTextarea() {
  if (!els.input) return;
  els.input.style.height = "auto";
  const maxHeight = 180; // px (coincide con CSS)
  const newHeight = Math.min(els.input.scrollHeight, maxHeight);
  els.input.style.height = `${newHeight}px`;
  els.input.style.overflowY = els.input.scrollHeight > maxHeight ? "auto" : "hidden";
}

function resetComposer() {
  if (!els.input) return;
  els.input.value = "";
  updateCharCounter();
  autoResizeTextarea();
}

function closeSidebar() {
  if (!els.sidebar || !els.sidebarOverlay || !els.sidebarToggle) return;
  els.sidebar.classList.remove("is-open");
  els.sidebarOverlay.classList.remove("is-visible");
  els.sidebarToggle.setAttribute("aria-expanded", "false");
  document.body.classList.remove("sidebar-open");
}

function openSidebar() {
  if (!els.sidebar || !els.sidebarOverlay || !els.sidebarToggle) return;
  els.sidebar.classList.add("is-open");
  els.sidebarOverlay.classList.add("is-visible");
  els.sidebarToggle.setAttribute("aria-expanded", "true");
  document.body.classList.add("sidebar-open");
}

function toggleSidebar() {
  if (!els.sidebar) return;
  if (els.sidebar.classList.contains("is-open")) {
    closeSidebar();
  } else {
    openSidebar();
  }
}

/* ------------------------------------------------------------
 * Lógica de conversación
 * ------------------------------------------------------------ */

function getHistoryForRequest() {
  // Excluir el mensaje de bienvenida (no está en state.messages) y limitar historial.
  return state.messages.slice(-CONFIG.MAX_HISTORY_MESSAGES);
}

async function handleSendMessage(rawMessage) {
  const message = String(rawMessage || "").trim();
  if (!message || state.isStreaming) return;

  if (message.length > CONFIG.MAX_MESSAGE_LENGTH) {
    announce("La consulta supera el límite de caracteres permitido.");
    return;
  }

  // Cerrar sidebar en móvil al enviar.
  closeSidebar();

  // Añadir mensaje de usuario.
  state.messages.push({ role: "user", content: message });
  appendMessage({ role: "user", content: message });
  resetComposer();

  // Crear mensaje asistente en streaming.
  const assistantMessageId = createMessageId();
  state.activeAssistantMessageId = assistantMessageId;
  appendMessage({ role: "assistant", content: "", streaming: true, id: assistantMessageId });

  const controller = new AbortController();
  state.activeController = controller;
  setStreamingUi(true);
  announce("Generando respuesta.");

  let assistantText = "";

  try {
    const result = await streamChat({
      message,
      history: getHistoryForRequest().slice(0, -1), // historial previo, sin el último user recién añadido
      signal: controller.signal,
      onDelta: (_delta, fullText) => {
        assistantText = fullText;
        updateAssistantMessage(assistantMessageId, assistantText, { streaming: true });
        scrollToBottom();
      },
      onMeta: (meta) => {
        // Punto de extensión: si el backend envía avisos de dominio/urgencia,
        // pueden mostrarse aquí. Por ahora solo se registra en consola.
        if (meta?.warning) {
          console.info("[Aviso del backend]", meta.warning);
        }
      },
    });

    assistantText = result.text || assistantText;
    updateAssistantMessage(assistantMessageId, assistantText, { streaming: false });

    // Guardar respuesta en historial (aunque sea vacía, para mantener coherencia).
    state.messages.push({ role: "assistant", content: assistantText });
    setStatus("ready", "Listo para consultar");
    announce("Respuesta recibida.");
  } catch (error) {
    const wasAborted = error instanceof ApiError && error.code === "ABORTED";

    if (wasAborted) {
      // Si el usuario canceló, conservar texto parcial si existe.
      if (assistantText.trim()) {
        updateAssistantMessage(assistantMessageId, assistantText, { streaming: false });
        state.messages.push({ role: "assistant", content: assistantText });
        setStatus("ready", "Respuesta detenida.");
        announce("Respuesta detenida por el usuario.");
      } else {
        // Sin contenido: eliminar burbuja vacía y también el último mensaje user del historial visual lógico.
        const article = els.messages.querySelector(`[data-message-id="${assistantMessageId}"]`);
        if (article) article.remove();
        // Mantener el mensaje del usuario en pantalla/historial para que pueda reintentarlo fácilmente.
        setStatus("ready", "Consulta cancelada.");
        announce("Consulta cancelada.");
      }
    } else {
      console.error("[Error de chat]", error);
      const userFacingMessage =
        error instanceof ApiError ? error.message : CONFIG.GENERIC_ERROR_MESSAGE;

      // Si no hubo texto, mostrar error en la burbuja del asistente.
      if (!assistantText.trim()) {
        markMessageAsError(assistantMessageId, userFacingMessage, {
          onRetry: () => {
            // Eliminar burbuja de error y reenviar el último mensaje del usuario.
            const article = els.messages.querySelector(`[data-message-id="${assistantMessageId}"]`);
            if (article) article.remove();
            // Quitar también el último user del estado porque handleSendMessage lo volverá a añadir.
            if (state.messages.length > 0 && state.messages[state.messages.length - 1].role === "user") {
              // Mantener consistencia: solo reenviar si coincide.
              const last = state.messages[state.messages.length - 1];
              if (last.content === message) {
                state.messages.pop();
                // Eliminar también el mensaje visual del usuario duplicado anterior? No: mejor solo reenviar.
                // Para evitar duplicados visuales, quitamos el último nodo de usuario.
                const userNodes = els.messages.querySelectorAll(".message--user");
                const lastUserNode = userNodes[userNodes.length - 1];
                if (lastUserNode) lastUserNode.remove();
              }
            }
            handleSendMessage(message);
          },
        });
      } else {
        // Hubo texto parcial: conservarlo y añadir nota de error.
        updateAssistantMessage(assistantMessageId, assistantText, { streaming: false });
        state.messages.push({ role: "assistant", content: assistantText });
        // Añadir mensaje de error separado.
        appendSystemError(userFacingMessage);
      }

      setStatus("error", "Error de conexión.");
      announce("Se ha producido un error.");
    }
  } finally {
    state.activeController = null;
    state.activeAssistantMessageId = null;
    setStreamingUi(false);
    if (els.input) {
      els.input.disabled = false;
      els.input.focus({ preventScroll: true });
    }
    scrollToBottom();
  }
}

/**
 * Añade un mensaje de error independiente (cuando ya hubo respuesta parcial).
 * @param {string} text
 */
function appendSystemError(text) {
  const article = document.createElement("article");
  article.className = "message message--assistant message--error";
  article.innerHTML = `
    <div class="message__avatar" aria-hidden="true">${getAvatarSvg("assistant")}</div>
    <div class="message__content">
      <p class="message__role">Sistema</p>
      <div class="message__bubble">
        <p class="message__error-text">${escapeHtml(text)}</p>
      </div>
    </div>
  `;
  els.messages.appendChild(article);
  scrollToBottom({ force: true });
}

function stopStreaming() {
  if (state.activeController) {
    state.activeController.abort();
  }
}

function startNewChat() {
  if (state.isStreaming) {
    stopStreaming();
  }

  state.messages = [];
  state.activeController = null;
  state.activeAssistantMessageId = null;

  // Limpiar mensajes y restaurar bienvenida.
  els.messages.innerHTML = `
    <article class="message message--assistant message--welcome" id="welcome-message">
      <div class="message__avatar" aria-hidden="true">
        ${getAvatarSvg("assistant")}
      </div>
      <div class="message__content">
        <p class="message__role">Asistente clínico documental</p>
        <div class="message__bubble">
          <p class="message__text">
            Hola. Soy el asistente documental del proyecto sobre <strong>colangiocarcinoma y tumores de vías biliares</strong>.
          </p>
          <p class="message__text">
            Puedo ayudarte a consultar la documentación clínica consolidada (guías ESMO, consenso 2026 y materiales ATUVIBI).
            Formula tu pregunta con la mayor precisión posible; por ejemplo, indicando el tema clínico, la prueba o el tratamiento que te interesa.
          </p>
          <p class="message__text message__text--muted">
            Mis respuestas se generan únicamente a partir de los fragmentos recuperados de la base documental. Si la información no está disponible, te lo indicaré explícitamente.
          </p>
        </div>
      </div>
    </article>
  `;

  resetComposer();
  setStatus("ready", "Listo para consultar");
  closeSidebar();
  announce("Nueva conversación iniciada.");
  if (els.input) els.input.focus();
}

/* ------------------------------------------------------------
 * Eventos
 * ------------------------------------------------------------ */

function bindEvents() {
  // Envío del formulario.
  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    handleSendMessage(els.input.value);
  });

  // Enter para enviar, Shift+Enter para salto de línea.
  els.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSendMessage(els.input.value);
    }
  });

  // Auto-resize y contador.
  els.input.addEventListener("input", () => {
    updateCharCounter();
    autoResizeTextarea();
  });

  // Botón detener.
  els.stopBtn.addEventListener("click", stopStreaming);

  // Nueva conversación.
  els.newChatBtn.addEventListener("click", startNewChat);

  // Sugerencias.
  if (els.suggestions) {
    els.suggestions.addEventListener("click", (event) => {
      const button = event.target.closest(".suggestion-btn");
      if (!button || state.isStreaming) return;
      const query = button.dataset.query || button.textContent.trim();
      if (!query) return;
      els.input.value = query;
      updateCharCounter();
      autoResizeTextarea();
      handleSendMessage(query);
    });
  }

  // Sidebar móvil.
  if (els.sidebarToggle) {
    els.sidebarToggle.addEventListener("click", toggleSidebar);
  }
  if (els.sidebarOverlay) {
    els.sidebarOverlay.addEventListener("click", closeSidebar);
  }

  // Cerrar sidebar con Escape.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (els.sidebar?.classList.contains("is-open")) {
        closeSidebar();
        els.sidebarToggle?.focus();
        return;
      }
      // Escape también detiene streaming si el foco está en el chat.
      if (state.isStreaming && document.activeElement === els.input) {
        // No detener por accidente; el usuario tiene el botón Detener.
      }
    }
  });

  // Ajustar al redimensionar.
  window.addEventListener("resize", () => {
    if (window.innerWidth > 900) {
      closeSidebar();
    }
  });
}

/* ------------------------------------------------------------
 * Comprobación inicial de backend (no bloqueante)
 * ------------------------------------------------------------ */

async function initialHealthCheck() {
  // Solo comprobamos si hay un endpoint configurado; si falla, no bloqueamos la UI.
  try {
    const result = await checkHealth({ timeoutMs: 5000 });
    if (result.ok) {
      setStatus("ready", "Conectado al servidor");
    } else {
      // Backend responde pero no OK (p.ej. 503). Mantener listo pero avisar.
      setStatus("ready", "Listo para consultar");
    }
  } catch {
    // Sin backend disponible todavía: la UI sigue usable (mostrará error al enviar).
    setStatus("ready", "Listo para consultar");
  }
}

/* ------------------------------------------------------------
 * Inicialización
 * ------------------------------------------------------------ */

function cacheElements() {
  els.form = document.getElementById("chat-form");
  els.input = document.getElementById("chat-input");
  els.sendBtn = document.getElementById("btn-send");
  els.stopBtn = document.getElementById("btn-stop");
  els.newChatBtn = document.getElementById("btn-new-chat");
  els.messages = document.getElementById("chat-messages");
  els.chatMain = document.getElementById("chat-main");
  els.charCount = document.getElementById("char-count");
  els.counter = document.getElementById("composer-counter");
  els.statusDot = document.getElementById("status-dot");
  els.statusText = document.getElementById("status-text");
  els.srStatus = document.getElementById("sr-status");
  els.sidebar = document.getElementById("sidebar");
  els.sidebarToggle = document.getElementById("sidebar-toggle");
  els.sidebarOverlay = document.getElementById("sidebar-overlay");
  els.suggestions = document.getElementById("suggestions");
}

function validateRequiredElements() {
  const required = [
    "form", "input", "sendBtn", "stopBtn", "newChatBtn",
    "messages", "chatMain", "charCount", "counter",
    "statusDot", "statusText",
  ];

  const missing = required.filter((key) => !els[key]);
  if (missing.length > 0) {
    throw new Error(`Faltan elementos del DOM requeridos: ${missing.join(", ")}`);
  }
}

function init() {
  cacheElements();
  validateRequiredElements();
  bindEvents();
  updateCharCounter();
  autoResizeTextarea();
  setStatus("ready", "Listo para consultar");

  // Comprobación de salud no bloqueante.
  void initialHealthCheck();

  console.info("[Asistente clínico] Interfaz inicializada.");
}

// Arranque cuando el DOM está listo.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

