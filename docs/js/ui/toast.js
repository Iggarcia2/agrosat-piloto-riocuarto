/**
 * Notificación flotante liviana (Toast).
 */

let toastTimer = null;

export function showToast(message, durationMs = 4800) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.style.display = "none";
  }, durationMs);
}
