/**
 * Cliente HTTP liviano con timeout explícito (AbortController) y carga segura de imágenes CORS.
 */

export async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    if (!resp.ok) {
      throw new Error(`Respuesta HTTP ${resp.status} al consultar ${new URL(url, window.location.href).hostname}`);
    }
    return await resp.json();
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("Tiempo de espera agotado al consultar el servidor externo. Verificá tu señal.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function loadImageCors(src, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => {
      img.src = "";
      reject(new Error("Tiempo de espera agotado al cargar imagen remota."));
    }, timeoutMs);

    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error("No se pudo cargar el recurso gráfico."));
    };
    img.src = src;
  });
}

export const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
