(() => {
  if (window.__SIGEP_RUKAN_BRIDGE_INITIALIZED__) {
    return;
  }
  window.__SIGEP_RUKAN_BRIDGE_INITIALIZED__ = true;

  const BRIDGE_VERSION = "1.0.0";

  function announceReady() {
    try {
      if (document.documentElement) {
        document.documentElement.dataset.sigepRukanBridge = BRIDGE_VERSION;
      }
      window.dispatchEvent(
        new CustomEvent("sigep-rukan-bridge-ready", {
          detail: { version: BRIDGE_VERSION },
        })
      );
    } catch (_) {
      // No bloquear la página anfitriona si aún carga documentElement
    }
  }

  announceReady();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", announceReady, { once: true });
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window || event.origin !== window.location.origin) {
      return;
    }
    const data = event.data;
    if (!data || data.source !== "SIGEP_WEB_RUKAN" || !data.requestId) {
      return;
    }

    if (data.action === "BRIDGE_HANDSHAKE") {
      announceReady();
      window.postMessage(
        {
          source: "SIGEP_EXT_RUKAN",
          requestId: data.requestId,
          response: { ok: true, installed: true, version: BRIDGE_VERSION },
        },
        window.location.origin
      );
      return;
    }

    try {
      const response = await chrome.runtime.sendMessage({
        type: "SIGEP_RUKAN_CMD",
        action: data.action,
        payload: data.payload || {},
      });
      window.postMessage(
        {
          source: "SIGEP_EXT_RUKAN",
          requestId: data.requestId,
          response: response || { ok: false, error: "Sin respuesta del conector Chrome." },
        },
        window.location.origin
      );
    } catch (err) {
      window.postMessage(
        {
          source: "SIGEP_EXT_RUKAN",
          requestId: data.requestId,
          response: {
            ok: false,
            error:
              err && err.message
                ? `Conector Chrome recargado o inactivo (${err.message}). Recarga esta pestaña.`
                : "No fue posible comunicarse con el conector Chrome.",
          },
        },
        window.location.origin
      );
    }
  });
})();
