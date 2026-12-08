const DEFAULT_LOGIN_URL = "https://authpssim.minvu.cl/";
const DEFAULT_CONSULTA_URL =
  "http://rukan.minvu.cl/minvu.rukan2.presentation.deploy/Views/InformacionPersona/ConsultaAhorro.aspx?internalPersistenceMode=0#no-back-button";
const DEFAULT_NEEDLE = "ConsultaAhorro.aspx";
const BRIDGE_VERSION = "1.0.0";

const SIGEP_URL_PATTERNS = [
  "https://sigep.lat/*",
  "https://www.sigep.lat/*",
  "https://consulta-habitacional-web.onrender.com/*",
  "http://localhost:*/*",
  "http://127.0.0.1:*/*",
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function injectBridgeIntoOpenSigepTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: SIGEP_URL_PATTERNS });
    for (const tab of tabs) {
      if (!tab.id) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["sigep-bridge.js"],
        });
      } catch (_) {
        // Ignorar pestañas en estado restringido
      }
    }
  } catch (_) {
    // Ignorar errores de consulta inicial
  }
}

async function findBestRukanTab(urlNeedle = DEFAULT_NEEDLE) {
  const needle = String(urlNeedle || DEFAULT_NEEDLE).toLowerCase();
  const sessionData = await chrome.storage.session.get("rukanTabId");
  const storedId = sessionData.rukanTabId;

  const allTabs = await chrome.tabs.query({});
  const minvuTabs = allTabs.filter((t) => {
    const u = String(t.url || "").toLowerCase();
    return u.includes("minvu.cl");
  });

  if (storedId) {
    const exactStored = minvuTabs.find((t) => t.id === storedId && String(t.url || "").toLowerCase().includes(needle));
    if (exactStored) return exactStored;
  }

  const consultaTab = minvuTabs.find((t) => String(t.url || "").toLowerCase().includes(needle));
  if (consultaTab) {
    await chrome.storage.session.set({ rukanTabId: consultaTab.id });
    return consultaTab;
  }

  if (storedId) {
    const fallbackStored = minvuTabs.find((t) => t.id === storedId);
    if (fallbackStored) return fallbackStored;
  }

  const rukanTab =
    minvuTabs.find((t) => String(t.url || "").toLowerCase().includes("rukan.minvu.cl")) ||
    minvuTabs[0] ||
    null;

  if (rukanTab && rukanTab.id) {
    await chrome.storage.session.set({ rukanTabId: rukanTab.id });
  }
  return rukanTab;
}

async function execInMainWorld(tabId, func, args = []) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func,
    args,
  });
  return results && results[0] ? results[0].result : null;
}

// Función autónoma ejecutada dentro de la pestaña RUKAN para inspección / diagnóstico
function domInspeccionarPantalla(config) {
  const stripAccents = (str) =>
    String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  const normSpace = (str) => String(str || "").replace(/\s+/g, " ").trim();

  const isVisible = (el) => {
    if (!el || el.disabled) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) === 0) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const describeEl = (el) => {
    const parts = [];
    for (const attr of ["id", "name", "type", "placeholder", "aria-label", "title", "class", "maxlength"]) {
      const val = el.getAttribute && el.getAttribute(attr);
      if (val) parts.push(`${attr}=${normSpace(val).slice(0, 60)}`);
    }
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl && normSpace(lbl.innerText)) {
        parts.push(`label=${normSpace(lbl.innerText).slice(0, 50)}`);
      }
    }
    const r = el.getBoundingClientRect();
    parts.push(`rect=${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}x${Math.round(r.height)}`);
    const txt = normSpace(el.innerText || el.value || "");
    if (txt) parts.push(`texto=${txt.slice(0, 60)}`);
    return parts.join(" | ");
  };

  const bodyTextLower = stripAccents((document.body ? document.body.innerText : "").toLowerCase());
  const captchaMarks = ["recaptcha", "hcaptcha", "no soy un robot", "verificacion humana"];
  const hasCaptchaFrame = Boolean(
    document.querySelector(
      'iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], .g-recaptcha, .h-captcha'
    )
  );
  const captchaDetectado =
    hasCaptchaFrame ||
    captchaMarks.some((m) => bodyTextLower.includes(m)) ||
    /\bcaptcha\b/i.test(bodyTextLower);

  const rawInputs = Array.from(document.querySelectorAll("input, textarea")).filter((el) => {
    const t = String(el.getAttribute("type") || "text").toLowerCase();
    if (["hidden", "password", "submit", "button", "checkbox", "radio", "file", "image", "reset"].includes(t)) {
      return false;
    }
    return isVisible(el);
  });

  rawInputs.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    if (Math.abs(ra.top - rb.top) > 8) return ra.top - rb.top;
    return ra.left - rb.left;
  });

  const findCssVisible = (css) => {
    if (!css) return null;
    try {
      return Array.from(document.querySelectorAll(css)).find(isVisible) || null;
    } catch (_) {
      return null;
    }
  };

  const keywordEl = (keywords, exclude = []) => {
    for (const el of rawInputs) {
      if (exclude.includes(el)) continue;
      const d = stripAccents(describeEl(el).toLowerCase());
      if (keywords.some((k) => d.includes(stripAccents(k.toLowerCase())))) {
        return el;
      }
    }
    return null;
  };

  const sel = (config && config.selectores) || {};
  const rutEl =
    findCssVisible(sel.campo_rut_css) ||
    keywordEl(["rut", "run"]) ||
    rawInputs[0] ||
    null;

  let dvEl =
    findCssVisible(sel.campo_dv_css) ||
    keywordEl(["dv", "digito", "verificador"], rutEl ? [rutEl] : []);
  if (!dvEl && rawInputs.length >= 2) {
    const candidates = rawInputs.filter((e) => e !== rutEl);
    const smallest = [...candidates].sort(
      (a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width
    )[0];
    dvEl = smallest || rawInputs[1] || null;
  }

  let cuentaEl =
    findCssVisible(sel.campo_cuenta_css) ||
    keywordEl(["cuenta", "ahorro"], [rutEl, dvEl].filter(Boolean));
  if (!cuentaEl) {
    if (rawInputs.length >= 3) {
      const remaining = rawInputs.filter((e) => e !== rutEl && e !== dvEl);
      cuentaEl = remaining[remaining.length - 1] || rawInputs[rawInputs.length - 1];
    } else if (rawInputs.length === 2) {
      cuentaEl = rawInputs[1];
    }
  }

  const botones = Array.from(
    document.querySelectorAll("button, input[type='submit'], input[type='button'], a")
  ).filter(isVisible);
  let botonEl = findCssVisible(sel.boton_consultar_css);
  if (!botonEl) {
    const preferred = ["buscar", "consultar", "aceptar", "ver", "siguiente", "ingresar"];
    for (const word of preferred) {
      const found = botones.find((b) => stripAccents(describeEl(b).toLowerCase()).includes(word));
      if (found) {
        botonEl = found;
        break;
      }
    }
    if (!botonEl && botones.length) botonEl = botones[0];
  }

  const selectsVisibles = Array.from(document.querySelectorAll("select")).filter(isVisible);
  const tieneBancoEstado = selectsVisibles.some((s) =>
    Array.from(s.options || []).some((o) => {
      const up = normSpace(o.text).toUpperCase();
      return up.includes("BANCO ESTADO") || up.replace(/\s+/g, "").includes("BANCOESTADO");
    })
  );

  const diagLines = [
    "Diagnóstico de campos en pestaña RUKAN",
    `URL: ${window.location.href}`,
    "",
    `INPUTS visibles (${rawInputs.length}):`,
    ...rawInputs.map((el, i) => `${i + 1}. ${describeEl(el)}`),
    "",
    `SELECT visibles (${selectsVisibles.length}):`,
    ...selectsVisibles.map((s, i) => {
      const opts = Array.from(s.options || [])
        .slice(0, 8)
        .map((o) => normSpace(o.text).slice(0, 50));
      return `${i + 1}. ${describeEl(s)} | opciones=[${opts.join(", ")}]`;
    }),
    "",
    `BOTONES/LINKS visibles (${botones.length}):`,
    ...botones.slice(0, 25).map((b, i) => `${i + 1}. ${describeEl(b)}`),
  ];

  return {
    url: window.location.href,
    titulo: document.title || "",
    captchaDetectado,
    campos: {
      rut: Boolean(rutEl),
      dv: Boolean(dvEl),
      cuenta: Boolean(cuentaEl),
      boton: Boolean(botonEl),
      bancoEstado: tieneBancoEstado,
      totalInputs: rawInputs.length,
    },
    detalleCampos: {
      rut: rutEl ? describeEl(rutEl) : "",
      dv: dvEl ? describeEl(dvEl) : "",
      cuenta: cuentaEl ? describeEl(cuentaEl) : "",
      boton: botonEl ? describeEl(botonEl) : "",
    },
    diagnosticoTexto: diagLines.join("\n"),
  };
}

// Paso 1 en DOM: instalar observadores de postback ASP.NET/DOM, llenar campos y disparar consulta
function domEnviarConsulta(registro, config, queryToken) {
  const stripAccents = (str) =>
    String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  const normSpace = (str) => String(str || "").replace(/\s+/g, " ").trim();

  const isVisible = (el) => {
    if (!el || el.disabled) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) === 0) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const describeEl = (el) => {
    const parts = [];
    for (const attr of ["id", "name", "type", "placeholder", "aria-label", "title", "class", "maxlength"]) {
      const val = el.getAttribute && el.getAttribute(attr);
      if (val) parts.push(`${attr}=${val}`);
    }
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl && lbl.innerText) parts.push(`label=${lbl.innerText}`);
    }
    const txt = normSpace(el.innerText || el.value || "");
    if (txt) parts.push(`texto=${txt.slice(0, 80)}`);
    return parts.join(" | ");
  };

  const needle = String((config && config.url_debe_contener) || "ConsultaAhorro.aspx").toLowerCase();
  if (!window.location.href.toLowerCase().includes(needle)) {
    return {
      ok: false,
      sessionExpired: true,
      error: "La pestaña de RUKAN salió de ConsultaAhorro.aspx. Verifica que tu sesión siga activa.",
    };
  }

  const bodyTextLower = stripAccents((document.body ? document.body.innerText : "").toLowerCase());
  const captchaMarks = ["recaptcha", "hcaptcha", "no soy un robot", "verificacion humana"];
  const hasCaptchaFrame = Boolean(
    document.querySelector(
      'iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], .g-recaptcha, .h-captcha'
    )
  );
  if (
    (config?.detener_si_aparece_captcha ?? true) &&
    (hasCaptchaFrame || captchaMarks.some((m) => bodyTextLower.includes(m)) || /\bcaptcha\b/i.test(bodyTextLower))
  ) {
    return {
      ok: false,
      captcha: true,
      error: "Se detectó verificación humana / CAPTCHA en RUKAN. Proceso detenido.",
    };
  }

  // Seleccionar Banco Estado solo si existe y aún no está seleccionado
  if (config?.seleccionar_banco_estado_si_existe !== false) {
    const selects = Array.from(document.querySelectorAll("select")).filter(isVisible);
    for (const s of selects) {
      const idx = Array.from(s.options || []).findIndex((o) => {
        const up = normSpace(o.text).toUpperCase();
        return up.includes("BANCO ESTADO") || up.replace(/\s+/g, "").includes("BANCOESTADO");
      });
      if (idx >= 0) {
        if (s.selectedIndex !== idx) {
          s.selectedIndex = idx;
          s.dispatchEvent(new Event("change", { bubbles: true }));
        }
        break;
      }
    }
  }

  const rawInputs = Array.from(document.querySelectorAll("input, textarea")).filter((el) => {
    const t = String(el.getAttribute("type") || "text").toLowerCase();
    if (["hidden", "password", "submit", "button", "checkbox", "radio", "file", "image", "reset"].includes(t)) {
      return false;
    }
    return isVisible(el);
  });

  rawInputs.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    if (Math.abs(ra.top - rb.top) > 8) return ra.top - rb.top;
    return ra.left - rb.left;
  });

  const findCssVisible = (css) => {
    if (!css) return null;
    try {
      return Array.from(document.querySelectorAll(css)).find(isVisible) || null;
    } catch (_) {
      return null;
    }
  };

  const keywordEl = (keywords, exclude = []) => {
    for (const el of rawInputs) {
      if (exclude.includes(el)) continue;
      const d = stripAccents(describeEl(el).toLowerCase());
      if (keywords.some((k) => d.includes(stripAccents(k.toLowerCase())))) {
        return el;
      }
    }
    return null;
  };

  const sel = (config && config.selectores) || {};
  const rutEl =
    findCssVisible(sel.campo_rut_css) ||
    keywordEl(["rut", "run"]) ||
    rawInputs[0] ||
    null;
  if (!rutEl) {
    return { ok: false, error: "No se encontró el campo RUT en la pantalla actual de RUKAN." };
  }

  let dvEl =
    findCssVisible(sel.campo_dv_css) ||
    keywordEl(["dv", "digito", "verificador"], [rutEl]);
  if (!dvEl && rawInputs.length >= 2) {
    const candidates = rawInputs.filter((e) => e !== rutEl);
    const smallest = [...candidates].sort(
      (a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width
    )[0];
    dvEl = smallest || rawInputs[1] || null;
  }
  if (!dvEl) {
    return { ok: false, error: "No se encontró la casilla de dígito verificador (DV)." };
  }

  let cuentaEl =
    findCssVisible(sel.campo_cuenta_css) ||
    keywordEl(["cuenta", "ahorro"], [rutEl, dvEl]);
  if (!cuentaEl) {
    if (rawInputs.length >= 3) {
      const remaining = rawInputs.filter((e) => e !== rutEl && e !== dvEl);
      cuentaEl = remaining[remaining.length - 1] || rawInputs[rawInputs.length - 1];
    } else if (rawInputs.length === 2) {
      cuentaEl = rawInputs[1];
    }
  }
  if (!cuentaEl) {
    return { ok: false, error: "No se encontró el campo N° de Cuenta de Ahorro." };
  }

  const getContenedorTexto = () => {
    const contCss = sel.contenedor_resultado_css || "";
    if (contCss) {
      const cEl = findCssVisible(contCss);
      if (cEl) return cEl.innerText || "";
    }
    return document.body ? document.body.innerText || "" : "";
  };

  // Preparar rastreador de respuesta (ASP.NET PageRequestManager + MutationObserver)
  if (window.__sigepMutationObserver) {
    try {
      window.__sigepMutationObserver.disconnect();
    } catch (_) {}
  }

  const state = {
    token: queryToken,
    startedAt: Date.now(),
    asyncStarted: false,
    asyncEnded: false,
    mutationCount: 0,
    lastMutationAt: Date.now(),
    prevText: getContenedorTexto(),
  };
  window.__sigepRukanState = state;

  try {
    const prm = window.Sys?.WebForms?.PageRequestManager?.getInstance?.();
    if (prm && !window.__sigepPrmHooked) {
      window.__sigepPrmHooked = true;
      prm.add_beginRequest(() => {
        if (window.__sigepRukanState) {
          window.__sigepRukanState.asyncStarted = true;
        }
      });
      prm.add_endRequest(() => {
        if (window.__sigepRukanState) {
          window.__sigepRukanState.asyncEnded = true;
          window.__sigepRukanState.lastMutationAt = Date.now();
        }
      });
    }
  } catch (_) {}

  if (document.body) {
    const obs = new MutationObserver(() => {
      if (window.__sigepRukanState && window.__sigepRukanState.token === queryToken) {
        window.__sigepRukanState.mutationCount += 1;
        window.__sigepRukanState.lastMutationAt = Date.now();
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    window.__sigepMutationObserver = obs;
  }

  const writeInput = (el, val) => {
    const strVal = String(val ?? "");
    el.focus();
    const proto =
      el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (nativeSetter) {
      nativeSetter.call(el, "");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      nativeSetter.call(el, strVal);
    } else {
      el.value = strVal;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
  };

  writeInput(rutEl, registro.rut_cuerpo);
  writeInput(dvEl, registro.dv);
  writeInput(cuentaEl, registro.cuenta_ahorro);

  if (sel.presionar_enter_en_vez_de_boton) {
    cuentaEl.focus();
    cuentaEl.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
    );
    cuentaEl.dispatchEvent(
      new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
    );
    return { ok: true };
  }

  const botones = Array.from(
    document.querySelectorAll("button, input[type='submit'], input[type='button'], a")
  ).filter(isVisible);
  let botonEl = findCssVisible(sel.boton_consultar_css);
  if (!botonEl) {
    const preferred = ["buscar", "consultar", "aceptar", "ver", "siguiente", "ingresar"];
    for (const word of preferred) {
      const found = botones.find((b) => stripAccents(describeEl(b).toLowerCase()).includes(word));
      if (found) {
        botonEl = found;
        break;
      }
    }
    if (!botonEl && botones.length) botonEl = botones[0];
  }

  if (botonEl) {
    botonEl.click();
  } else {
    cuentaEl.focus();
    cuentaEl.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
    );
  }

  return { ok: true };
}

// Paso 2 en DOM: verificar si el postback terminó y extraer Saldo UF Mes y Saldo UF Día
function domVerificarYExtraerResultado(config, queryToken, elapsedMs) {
  const stripAccents = (str) =>
    String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  const normSpace = (str) => String(str || "").replace(/\s+/g, " ").trim();
  const normKey = (str) => stripAccents(String(str || "").toLowerCase()).replace(/[^a-z0-9]+/g, "");

  if (document.readyState !== "complete") {
    return { ready: false, reason: "document_loading" };
  }

  try {
    const prm = window.Sys?.WebForms?.PageRequestManager?.getInstance?.();
    if (prm && prm.get_isInAsyncPostBack && prm.get_isInAsyncPostBack()) {
      return { ready: false, reason: "aspnet_async_postback" };
    }
  } catch (_) {}

  // Verificar si existe un UpdateProgress / spinner visible
  const spinners = document.querySelectorAll(
    '[id*="UpdateProgress" i], [id*="cargando" i], [class*="loading" i], [aria-busy="true"]'
  );
  for (const sp of spinners) {
    const st = window.getComputedStyle(sp);
    const r = sp.getBoundingClientRect();
    if (st.display !== "none" && st.visibility !== "hidden" && r.width > 4 && r.height > 4) {
      return { ready: false, reason: "spinner_visible" };
    }
  }

  const sel = (config && config.selectores) || {};
  let rawText = "";
  if (sel.contenedor_resultado_css) {
    try {
      const el = document.querySelector(sel.contenedor_resultado_css);
      if (el) rawText = el.innerText || "";
    } catch (_) {}
  }
  if (!rawText && document.body) {
    rawText = document.body.innerText || "";
  }

  const bodyLower = stripAccents(rawText.toLowerCase());
  const captchaMarks = ["recaptcha", "hcaptcha", "no soy un robot", "verificacion humana"];
  const hasCaptchaFrame = Boolean(
    document.querySelector(
      'iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], .g-recaptcha, .h-captcha'
    )
  );
  if (
    (config?.detener_si_aparece_captcha ?? true) &&
    (hasCaptchaFrame || captchaMarks.some((m) => bodyLower.includes(m)) || /\bcaptcha\b/i.test(bodyLower))
  ) {
    return {
      ready: true,
      captcha: true,
      error: "Apareció verificación humana / CAPTCHA en RUKAN. Proceso detenido.",
    };
  }

  const st = window.__sigepRukanState;
  const fullReloaded = !st || st.token !== queryToken;
  const asyncCompleted = Boolean(st && st.asyncEnded);
  const textChanged = Boolean(st && rawText !== st.prevText);
  const quietMs = st ? Date.now() - st.lastMutationAt : 9999;

  const modoVelocidad = config?.modo_velocidad || "fluido";
  const pausaClasicaMs = Math.max(400, Number(config?.pausa_entre_consultas_segundos ?? 2.0) * 1000);

  if (modoVelocidad === "clasico") {
    if (elapsedMs < pausaClasicaMs) {
      return { ready: false, reason: "waiting_classic_pause" };
    }
  } else {
    const minSettleMs = Math.max(180, Number(config?.estabilizacion_ms ?? 260));
    const fallbackSameDomMs = Math.max(1100, Number(config?.espera_max_sin_cambio_ms ?? 1500));

    if (fullReloaded || asyncCompleted || textChanged) {
      if (quietMs < minSettleMs) {
        return { ready: false, reason: "settling_dom" };
      }
    } else if (elapsedMs < fallbackSameDomMs || quietMs < 300) {
      return { ready: false, reason: "waiting_response" };
    }
  }

  if (window.__sigepMutationObserver) {
    try {
      window.__sigepMutationObserver.disconnect();
    } catch (_) {}
  }

  // Extracción exacta de Saldo UF Mes y Saldo UF Día
  const targetLabels = {
    saldo_uf_mes: "Saldo UF Mes",
    saldo_uf_dia: "Saldo UF Día",
  };
  const boundaryLabels = [
    "Saldo UF Mes",
    "Saldo UF Día",
    "Saldo UF Dia",
    "Fecha de Consulta",
    "Fecha de Apertura",
    "Monto Bloqueado",
    "Saldo Acreditado",
    "Entidad Financiera",
    "Numero de Cuenta",
    "N° de Cuenta",
  ];

  const lineIsAnyLabel = (line) => {
    const nk = normKey(line);
    return boundaryLabels.some((lbl) => nk === normKey(lbl) || nk.startsWith(normKey(lbl)));
  };

  // Separar tanto por saltos de línea como por tabulaciones de celdas <td>
  const segments = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const tabParts = rawLine.split(/\t+/).map(normSpace).filter(Boolean);
    if (tabParts.length > 1) {
      segments.push(...tabParts);
    } else {
      const cleaned = normSpace(rawLine);
      if (cleaned) segments.push(cleaned);
    }
  }

  const values = { saldo_uf_mes: "", saldo_uf_dia: "" };

  for (const [key, label] of Object.entries(targetLabels)) {
    const labelNorm = normKey(label);
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const segNorm = normKey(seg);
      if (segNorm.includes(labelNorm)) {
        let val = "";
        if (seg.includes(":")) {
          val = seg.split(":").slice(1).join(":").trim();
        } else if (segNorm !== labelNorm) {
          // Ej: "Saldo UF Mes 31,766" en la misma celda
          const regexInline = new RegExp(
            stripAccents(label).replace(/\s+/g, "\\s+") + "\\s*:?\\s*(.+)$",
            "i"
          );
          const m = stripAccents(seg).match(regexInline);
          if (m && m[1]) val = m[1].trim();
        }
        if (!val && i + 1 < segments.length && !lineIsAnyLabel(segments[i + 1])) {
          val = segments[i + 1].trim();
        }
        val = val.replace(/\s+ⓘ$|\s+i$/i, "").trim();
        if (val && !lineIsAnyLabel(val)) {
          values[key] = val.slice(0, 40);
          break;
        }
      }
    }
  }

  // Fallback sobre texto plano colapsado
  const collapsed = normSpace(rawText);
  const collapsedPlain = stripAccents(collapsed);
  for (const [key, label] of Object.entries(targetLabels)) {
    if (values[key]) continue;
    const patStr = stripAccents(label).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const reLabel = new RegExp(patStr + "\\s*:?", "i");
    const match = reLabel.exec(collapsedPlain);
    if (match) {
      const start = match.index + match[0].length;
      const tailPlain = collapsedPlain.slice(start);
      let endOffset = Math.min(tailPlain.length, 60);
      for (const other of boundaryLabels) {
        if (normKey(other) === normKey(label)) continue;
        const otherPat = stripAccents(other)
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          .replace(/\s+/g, "\\s+");
        const mOther = new RegExp(otherPat + "\\s*:?", "i").exec(tailPlain);
        if (mOther && mOther.index < endOffset) {
          endOffset = mOther.index;
        }
      }
      const extracted = collapsed
        .slice(start, start + endOffset)
        .replace(/^[\s:-]+|[\s:-]+$/g, "")
        .replace(/\s+ⓘ$|\s+i$/i, "")
        .trim();
      if (extracted) {
        values[key] = extracted.slice(0, 40);
      }
    }
  }

  const foundAny = Boolean(values.saldo_uf_mes || values.saldo_uf_dia);
  let observacion = "";
  if (!foundAny) {
    if (
      bodyLower.includes("no") &&
      ["registro", "informacion", "cuenta", "existe", "encontr"].some((w) => bodyLower.includes(w))
    ) {
      // Buscar la línea breve con el aviso de sin registros
      const msgSeg = segments.find((s) => {
        const sl = stripAccents(s.toLowerCase());
        return (
          sl.includes("no ") &&
          ["registro", "informacion", "cuenta", "existe", "encontr"].some((w) => sl.includes(w))
        );
      });
      observacion = (msgSeg || "RUKAN informó que no existen registros para esta cuenta.").slice(0, 220);
    } else {
      observacion = "No se detectaron Saldos UF en la respuesta de RUKAN.";
    }
  }

  return {
    ready: true,
    captcha: false,
    values,
    foundAny,
    observacion,
    url: window.location.href,
  };
}

async function handleStatus(payload = {}) {
  const needle = payload.url_debe_contener || DEFAULT_NEEDLE;
  const tab = await findBestRukanTab(needle);
  if (!tab || !tab.id) {
    return {
      ok: true,
      version: BRIDGE_VERSION,
      pestanaAbierta: false,
      enConsultaAhorro: false,
      urlActual: "",
      mensaje: "No hay ninguna pestaña de RUKAN / MINVU abierta en este navegador.",
    };
  }

  const urlActual = tab.url || "";
  const enConsulta = urlActual.toLowerCase().includes(String(needle).toLowerCase());

  if (!enConsulta) {
    return {
      ok: true,
      version: BRIDGE_VERSION,
      pestanaAbierta: true,
      tabId: tab.id,
      enConsultaAhorro: false,
      urlActual,
      mensaje: "Pestaña MINVU abierta, pero aún no se encuentra en ConsultaAhorro.aspx.",
    };
  }

  try {
    const info = await execInMainWorld(tab.id, domInspeccionarPantalla, [payload]);
    return {
      ok: true,
      version: BRIDGE_VERSION,
      pestanaAbierta: true,
      tabId: tab.id,
      enConsultaAhorro: true,
      urlActual: info?.url || urlActual,
      captchaDetectado: Boolean(info?.captchaDetectado),
      campos: info?.campos || null,
      detalleCampos: info?.detalleCampos || null,
      mensaje: info?.captchaDetectado
        ? "Verificación humana detectada en la pestaña de RUKAN."
        : "Pantalla Consulta Ahorro verificada y lista para ejecutar lote.",
    };
  } catch (err) {
    return {
      ok: false,
      version: BRIDGE_VERSION,
      pestanaAbierta: true,
      tabId: tab.id,
      enConsultaAhorro: enConsulta,
      urlActual,
      error: err?.message || "No se pudo inspeccionar la pestaña de RUKAN.",
    };
  }
}

async function handleOpenUrl(targetUrl, focus = true) {
  const existing = await findBestRukanTab();
  if (existing && existing.id) {
    const updated = await chrome.tabs.update(existing.id, { url: targetUrl, active: focus });
    if (focus && updated.windowId) {
      await chrome.windows.update(updated.windowId, { focused: true });
    }
    await chrome.storage.session.set({ rukanTabId: existing.id });
    return { ok: true, tabId: existing.id, url: targetUrl };
  }

  const created = await chrome.tabs.create({ url: targetUrl, active: focus });
  if (created && created.id) {
    await chrome.storage.session.set({ rukanTabId: created.id });
  }
  return { ok: true, tabId: created?.id || null, url: targetUrl };
}

async function handleConsultarRegistro(payload = {}) {
  const { registro, config = {} } = payload;
  if (!registro || !registro.rut_cuerpo || !registro.dv || !registro.cuenta_ahorro) {
    return { ok: false, error: "Registro incompleto (requiere RUT, DV y cuenta de ahorro)." };
  }

  const needle = config.url_debe_contener || DEFAULT_NEEDLE;
  const tab = await findBestRukanTab(needle);
  if (!tab || !tab.id) {
    return {
      ok: false,
      fatal: true,
      error: "No se encontró la pestaña de RUKAN abierta. Pulsa 'Abrir RUKAN' primero.",
    };
  }

  if (!String(tab.url || "").toLowerCase().includes(String(needle).toLowerCase())) {
    return {
      ok: false,
      fatal: true,
      error: "La pestaña de RUKAN no está en ConsultaAhorro.aspx. Inicia sesión e ingresa a Consulta Ahorro.",
    };
  }

  const queryToken = `q_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  let envio;
  try {
    envio = await execInMainWorld(tab.id, domEnviarConsulta, [registro, config, queryToken]);
  } catch (err) {
    return {
      ok: false,
      error: `Error al ingresar datos en RUKAN: ${err?.message || err}`,
    };
  }

  if (!envio || !envio.ok) {
    return {
      ok: false,
      captcha: Boolean(envio?.captcha),
      fatal: Boolean(envio?.captcha || envio?.sessionExpired),
      error: envio?.error || "No fue posible enviar la consulta en RUKAN.",
    };
  }

  const startMs = Date.now();
  const timeoutMs = 35000;

  while (Date.now() - startMs < timeoutMs) {
    await sleep(140);
    let currentTab;
    try {
      currentTab = await chrome.tabs.get(tab.id);
    } catch (_) {
      return {
        ok: false,
        fatal: true,
        error: "La pestaña de RUKAN fue cerrada durante la ejecución.",
      };
    }

    if (currentTab.status !== "complete") {
      continue;
    }

    if (!String(currentTab.url || "").toLowerCase().includes(String(needle).toLowerCase())) {
      // Si salió de ConsultaAhorro.aspx y no fue una redirección de cierre de sesión, intentar volver si estaba autenticado
      if (String(currentTab.url || "").toLowerCase().includes("authpssim")) {
        return {
          ok: false,
          fatal: true,
          error: "La sesión de RUKAN expiró (redirigido al portal de autenticación MINVU).",
        };
      }
    }

    try {
      const check = await execInMainWorld(tab.id, domVerificarYExtraerResultado, [
        config,
        queryToken,
        Date.now() - startMs,
      ]);
      if (!check || !check.ready) {
        continue;
      }
      if (check.captcha) {
        return {
          ok: false,
          captcha: true,
          fatal: true,
          error: check.error || "Verificación humana / CAPTCHA detectada en RUKAN.",
        };
      }

      const extraPauseMs = Math.max(0, Number(config.pausa_entre_registros_ms ?? 180));
      if (extraPauseMs > 0) {
        await sleep(extraPauseMs);
      }

      return {
        ok: true,
        saldo_uf_mes: check.values?.saldo_uf_mes || "",
        saldo_uf_dia: check.values?.saldo_uf_dia || "",
        estado: check.foundAny ? "ok" : "sin_resultado_detectado",
        error: check.foundAny ? "" : check.observacion || "",
      };
    } catch (_) {
      // Durante recarga completa de postback el contexto JS cambia por unos milisegundos; reintentar
      continue;
    }
  }

  return {
    ok: false,
    error: "Tiempo de espera agotado (35 s) aguardando respuesta de RUKAN.",
  };
}

async function handleDiagnostico(payload = {}) {
  const needle = payload.url_debe_contener || DEFAULT_NEEDLE;
  const tab = await findBestRukanTab(needle);
  if (!tab || !tab.id) {
    return { ok: false, error: "No hay ninguna pestaña de RUKAN abierta para diagnosticar." };
  }
  try {
    const info = await execInMainWorld(tab.id, domInspeccionarPantalla, [payload]);
    return {
      ok: true,
      diagnostico: info?.diagnosticoTexto || "Sin datos de diagnóstico.",
      campos: info?.campos || null,
      detalleCampos: info?.detalleCampos || null,
    };
  } catch (err) {
    return {
      ok: false,
      error: `No se pudo ejecutar el diagnóstico: ${err?.message || err}`,
    };
  }
}

async function dispatchAction(action, payload = {}) {
  switch (action) {
    case "STATUS":
      return await handleStatus(payload);
    case "OPEN_LOGIN":
      return await handleOpenUrl(payload.login_url || DEFAULT_LOGIN_URL, payload.focus !== false);
    case "GO_CONSULTA":
      return await handleOpenUrl(
        payload.consulta_ahorro_url || DEFAULT_CONSULTA_URL,
        payload.focus !== false
      );
    case "FOCUS_RUKAN": {
      const tab = await findBestRukanTab();
      if (!tab || !tab.id) {
        return await handleOpenUrl(DEFAULT_LOGIN_URL, true);
      }
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId) {
        await chrome.windows.update(tab.windowId, { focused: true });
      }
      return { ok: true, tabId: tab.id, url: tab.url };
    }
    case "CONSULTAR_REGISTRO":
      return await handleConsultarRegistro(payload);
    case "DIAGNOSTICO":
      return await handleDiagnostico(payload);
    default:
      return { ok: false, error: `Acción desconocida: ${action}` };
  }
}

chrome.runtime.onInstalled.addListener(() => {
  injectBridgeIntoOpenSigepTabs();
});

chrome.runtime.onStartup.addListener(() => {
  injectBridgeIntoOpenSigepTabs();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "SIGEP_RUKAN_CMD") {
    return false;
  }
  (async () => {
    try {
      const res = await dispatchAction(message.action, message.payload || {});
      sendResponse(res);
    } catch (err) {
      sendResponse({
        ok: false,
        error: err && err.message ? err.message : "Error interno en el conector Chrome.",
      });
    }
  })();
  return true;
});
