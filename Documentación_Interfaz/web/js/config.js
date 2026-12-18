/**
 * Configuración centralizada de la interfaz web.
 *
 * Este archivo concentra los parámetros de conexión y comportamiento
 * para facilitar la integración con el backend FastAPI sin modificar
 * la lógica de la aplicación.
 *
 * Contrato esperado del backend (recomendado):
 * - POST /api/chat
 *   Body JSON: { "message": string, "history": Array<{role:"user"|"assistant", content:string}> }
 *   Respuesta: streaming (text/event-stream o chunks de texto) o JSON.
 *
 * Formatos de streaming tolerados por el cliente:
 * - SSE: líneas "data: {...}" con JSON { delta, content, text, message, sources, done, error }
 * - NDJSON: una línea JSON por chunk
 * - Texto plano chunked (fallback)
 */
export const CONFIG = {
  /**
   * Base URL del backend.
   * - Cadena vacía ("") = mismo origen (recomendado cuando FastAPI sirve /web).
   * - Ejemplo local: "http://127.0.0.1:8000"
   * - Ejemplo túnel: "https://<id>.devtunnels.ms"
   */
  API_BASE_URL: "",

  /** Endpoints relativos a API_BASE_URL. */
  ENDPOINTS: {
    CHAT: "/api/chat",
    HEALTH: "/api/health",
  },

  /** Tiempo máximo de espera para la petición completa (ms). 0 = sin timeout. */
  REQUEST_TIMEOUT_MS: 120000,

  /** Número máximo de mensajes previos enviados como historial (sin contar el actual). */
  MAX_HISTORY_MESSAGES: 12,

  /** Límite de caracteres del campo de consulta (debe coincidir con maxlength del HTML). */
  MAX_MESSAGE_LENGTH: 2000,

  /** Mostrar/ocultar etiqueta de hora en los mensajes. */
  SHOW_TIMESTAMPS: true,

  /** Desplazar automáticamente al final durante el streaming. */
  AUTO_SCROLL: true,

  /** Mensaje de fallback cuando no hay conectividad o el backend no responde. */
  NETWORK_ERROR_MESSAGE:
    "No se ha podido conectar con el servidor. Comprueba que el backend esté en ejecución e inténtalo de nuevo.",

  /** Mensaje de fallback para errores genéricos del servidor. */
  GENERIC_ERROR_MESSAGE:
    "Se ha producido un error al procesar la consulta. Inténtalo de nuevo en unos momentos.",
};
