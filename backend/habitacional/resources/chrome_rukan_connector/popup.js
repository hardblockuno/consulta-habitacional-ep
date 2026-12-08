const SIGEP_ADMIN_URL = "https://sigep.lat/admin-rukan-ahorro";

async function sendCmd(action, payload = {}) {
  return await chrome.runtime.sendMessage({
    type: "SIGEP_RUKAN_CMD",
    action,
    payload,
  });
}

async function refreshStatus() {
  const dot = document.getElementById("dot-rukan");
  const label = document.getElementById("label-rukan");
  const detail = document.getElementById("detail-rukan");

  try {
    const res = await sendCmd("STATUS");
    if (res?.enConsultaAhorro && !res?.captchaDetectado) {
      dot.className = "dot dot-emerald";
      label.textContent = "Consulta Ahorro lista";
      detail.textContent = "Campos RUT, DV y Cuenta detectados.";
    } else if (res?.pestanaAbierta) {
      dot.className = "dot dot-amber";
      label.textContent = "RUKAN abierto (falta ir a Consulta Ahorro)";
      detail.textContent = res.mensaje || "";
    } else {
      dot.className = "dot dot-neutral";
      label.textContent = "RUKAN cerrado";
      detail.textContent = "Inicia sesión en RUKAN antes de ejecutar un lote.";
    }
  } catch (err) {
    dot.className = "dot dot-rose";
    label.textContent = "Error al consultar estado";
    detail.textContent = err?.message || "";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  refreshStatus();

  document.getElementById("btn-open-sigep").addEventListener("click", async () => {
    const tabs = await chrome.tabs.query({
      url: ["https://sigep.lat/*", "https://www.sigep.lat/*", "http://localhost:*/*"],
    });
    if (tabs.length > 0 && tabs[0].id) {
      await chrome.tabs.update(tabs[0].id, { active: true });
      if (tabs[0].windowId) {
        await chrome.windows.update(tabs[0].windowId, { focused: true });
      }
    } else {
      await chrome.tabs.create({ url: SIGEP_ADMIN_URL, active: true });
    }
    window.close();
  });

  document.getElementById("btn-open-login").addEventListener("click", async () => {
    await sendCmd("OPEN_LOGIN", { focus: true });
    window.close();
  });

  document.getElementById("btn-go-consulta").addEventListener("click", async () => {
    await sendCmd("GO_CONSULTA", { focus: true });
    window.close();
  });
});
