const CONFIG_STORAGE_KEY = "sigep_admin_rukan_config_v1";

export const DEFAULT_RUKAN_CONFIG = {
  login_url: "https://authpssim.minvu.cl/",
  consulta_ahorro_url:
    "http://rukan.minvu.cl/minvu.rukan2.presentation.deploy/Views/InformacionPersona/ConsultaAhorro.aspx?internalPersistenceMode=0#no-back-button",
  url_debe_contener: "ConsultaAhorro.aspx",
  modo_velocidad: "fluido", // "fluido" | "clasico"
  pausa_entre_consultas_segundos: 2.0,
  estabilizacion_ms: 260,
  espera_max_sin_cambio_ms: 1500,
  pausa_entre_registros_ms: 180,
  seleccionar_banco_estado_si_existe: true,
  detener_si_aparece_captcha: true,
  selectores: {
    campo_rut_css: "",
    campo_dv_css: "",
    campo_cuenta_css: "",
    boton_consultar_css: "",
    contenedor_resultado_css: "",
    presionar_enter_en_vez_de_boton: false,
  },
};

export function loadRukanConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RUKAN_CONFIG, selectores: { ...DEFAULT_RUKAN_CONFIG.selectores } };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_RUKAN_CONFIG,
      ...parsed,
      selectores: {
        ...DEFAULT_RUKAN_CONFIG.selectores,
        ...(parsed?.selectores || {}),
      },
    };
  } catch {
    return { ...DEFAULT_RUKAN_CONFIG, selectores: { ...DEFAULT_RUKAN_CONFIG.selectores } };
  }
}

export function saveRukanConfig(cfg) {
  const merged = {
    ...DEFAULT_RUKAN_CONFIG,
    ...cfg,
    selectores: {
      ...DEFAULT_RUKAN_CONFIG.selectores,
      ...(cfg?.selectores || {}),
    },
  };
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(merged));
  return merged;
}

export function isBridgeMarkerPresent() {
  if (typeof document === "undefined") return false;
  return Boolean(document.documentElement?.dataset?.sigepRukanBridge);
}

export function sendBridgeCommand(action, payload = {}, timeoutMs = 42000) {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve({ ok: false, error: "Entorno de navegador no disponible." });
      return;
    }

    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    let settled = false;

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", onMessage);
      resolve({
        ok: false,
        timeout: true,
        error:
          action === "BRIDGE_HANDSHAKE"
            ? "Conector Chrome no detectado."
            : "Tiempo de espera agotado esperando respuesta del conector Chrome.",
      });
    }, timeoutMs);

    function onMessage(event) {
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      const data = event.data;
      if (!data || data.source !== "SIGEP_EXT_RUKAN" || data.requestId !== requestId) {
        return;
      }
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(data.response || { ok: false, error: "Respuesta vacía del conector." });
    }

    window.addEventListener("message", onMessage);
    window.postMessage(
      {
        source: "SIGEP_WEB_RUKAN",
        requestId,
        action,
        payload,
      },
      window.location.origin
    );
  });
}

export async function detectBridge(timeoutMs = 700) {
  const res = await sendBridgeCommand("BRIDGE_HANDSHAKE", {}, timeoutMs);
  if (res?.ok && res?.installed) {
    return { installed: true, version: res.version || "1.0.0" };
  }
  if (isBridgeMarkerPresent()) {
    return {
      installed: true,
      version: document.documentElement.dataset.sigepRukanBridge || "1.0.0",
    };
  }
  return { installed: false, version: "" };
}
