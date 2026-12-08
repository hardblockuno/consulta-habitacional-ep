import { useEffect, useState } from "react";
import {
  AlertCircle,
  Camera,
  Check,
  ExternalLink,
  FileText,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { api, despertarServidor } from "../api/client.js";
import FooterLegal from "../components/FooterLegal.jsx";

const OPCIONES_RECINTOS = [
  "Baño",
  "Cocina",
  "Techumbre / Cubierta",
  "Dormitorio Principal",
  "Dormitorio Secundario",
  "Living - Comedor",
  "Fachada / Muros Exteriores",
  "Instalación Eléctrica",
  "Instalación Sanitaria / Gas",
  "Patio / Cierros / Acceso",
  "Otro",
];

export default function PortalPostventaPublico() {
  const [tab, setTab] = useState("ingresar"); // "ingresar" | "consultar"
  const [rutConsultaDirecta, setRutConsultaDirecta] = useState("");

  // Pre-calentar servidor apenas se abre el portal (mientras la familia completa el formulario)
  useEffect(() => {
    despertarServidor();
    const interval = setInterval(() => {
      despertarServidor();
    }, 10 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const handleIrAConsulta = (rutParaConsultar = "") => {
    if (rutParaConsultar) {
      setRutConsultaDirecta(rutParaConsultar);
    }
    setTab("consultar");
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f7f9] text-slate-900 antialiased">
      {/* Franja superior institucional */}
      <div className="h-1 w-full bg-[#1e3a5f]" />

      {/* Encabezado Institucional */}
      <header className="border-b border-slate-200/90 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3.5 min-w-0">
            <img
              src="/sigep-symbol.png"
              alt="SIGEP"
              className="h-10 w-10 object-contain shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-wide uppercase text-[#1e3a5f]">
                SIGEP · Entidad Patrocinante
              </p>
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 leading-snug">
                Atención de Postventa Habitacional
              </h1>
            </div>
          </div>
          <p className="hidden sm:block text-right text-xs text-slate-500 max-w-[200px] leading-snug">
            Ingreso y seguimiento de requerimientos de vivienda
          </p>
        </div>
      </header>

      {/* Contenedor Principal */}
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-9">
        {/* Navegación por pestañas */}
        <div className="mb-5 grid grid-cols-2 rounded-lg border border-slate-200 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setTab("ingresar")}
            className={`min-h-[44px] rounded-md px-3 py-2 text-sm font-medium transition-all ${
              tab === "ingresar"
                ? "bg-[#1e3a5f] text-white shadow-2xs"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            Ingresar solicitud
          </button>
          <button
            type="button"
            onClick={() => setTab("consultar")}
            className={`min-h-[44px] rounded-md px-3 py-2 text-sm font-medium transition-all ${
              tab === "consultar"
                ? "bg-[#1e3a5f] text-white shadow-2xs"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            Consultar por RUT
          </button>
        </div>

        {/* Tarjeta Principal */}
        <div className="rounded-lg border border-slate-200/90 bg-white p-5 sm:p-7 shadow-xs">
          {tab === "ingresar" ? (
            <FormularioPublico onIrAConsulta={handleIrAConsulta} />
          ) : (
            <ConsultaPublica rutInicial={rutConsultaDirecta} />
          )}
        </div>
      </main>

      <FooterLegal
        subtitle="Plan Social · Entidad Patrocinante Habitacional"
        className="mt-6 py-5 bg-white border-t border-slate-200/80"
      />
    </div>
  );
}

/* =========================================================================
   FORMULARIO DE INGRESO DINÁMICO POR RECINTO
   ========================================================================= */
function FormularioPublico({ onIrAConsulta }) {
  const [rut, setRut] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [comite, setComite] = useState("");
  const [vivienda, setVivienda] = useState("");
  const [esUrgente, setEsUrgente] = useState(false);

  const [recintosItems, setRecintosItems] = useState([
    {
      id: "item-1",
      recinto: "Baño",
      otroRecinto: "",
      observaciones: "",
      foto: null,
      fotoPreview: null,
      procesando: false,
    },
  ]);

  const [enviando, setEnviando] = useState(false);
  const [esperaLarga, setEsperaLarga] = useState(false);
  const [errorValidacion, setErrorValidacion] = useState("");
  const [ticketCreado, setTicketCreado] = useState(null);

  useEffect(() => {
    if (!enviando) {
      setEsperaLarga(false);
      return;
    }
    const timer = setTimeout(() => setEsperaLarga(true), 4000);
    return () => clearTimeout(timer);
  }, [enviando]);

  const agregarRecinto = () => {
    const usados = recintosItems.map((r) => r.recinto);
    const siguienteSugerido =
      OPCIONES_RECINTOS.find((op) => op !== "Otro" && !usados.includes(op)) ||
      "Cocina";

    setRecintosItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        recinto: siguienteSugerido,
        otroRecinto: "",
        observaciones: "",
        foto: null,
        fotoPreview: null,
        procesando: false,
      },
    ]);
  };

  const eliminarRecinto = (id) => {
    if (recintosItems.length <= 1) return;
    const itemABorrar = recintosItems.find((r) => r.id === id);
    if (itemABorrar?.fotoPreview) {
      URL.revokeObjectURL(itemABorrar.fotoPreview);
    }
    setRecintosItems((prev) => prev.filter((r) => r.id !== id));
  };

  const actualizarRecinto = (id, campo, valor) => {
    setRecintosItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [campo]: valor } : item))
    );
  };

  // Compresión rápida en el navegador para evitar subidas lentas en red móvil
  const comprimirImagenCliente = (file, maxSide = 1400, quality = 0.82) =>
    new Promise((resolve) => {
      if (!file || file.size <= 350 * 1024) {
        resolve(file);
        return;
      }
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        try {
          let { width, height } = img;
          if (Math.max(width, height) > maxSide) {
            const ratio = maxSide / Math.max(width, height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(
            (blob) => {
              URL.revokeObjectURL(objUrl);
              if (blob && blob.size < file.size) {
                const nombreBase = file.name.replace(/\.[^/.]+$/, "");
                resolve(new File([blob], `${nombreBase}.jpg`, { type: "image/jpeg" }));
              } else {
                resolve(file);
              }
            },
            "image/jpeg",
            quality
          );
        } catch {
          URL.revokeObjectURL(objUrl);
          resolve(file);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve(file);
      };
      img.src = objUrl;
    });

  const handleFotoRecinto = async (id, file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Por favor seleccione un archivo de imagen válido (JPG, PNG, WEBP).");
      return;
    }

    actualizarRecinto(id, "procesando", true);
    const archivoFinal = await comprimirImagenCliente(file);
    const previewUrl = URL.createObjectURL(archivoFinal);
    setRecintosItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          if (item.fotoPreview) URL.revokeObjectURL(item.fotoPreview);
          return {
            ...item,
            foto: archivoFinal,
            fotoPreview: previewUrl,
            procesando: false,
          };
        }
        return item;
      })
    );
    setErrorValidacion("");
  };

  const quitarFotoRecinto = (id) => {
    setRecintosItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          if (item.fotoPreview) URL.revokeObjectURL(item.fotoPreview);
          return { ...item, foto: null, fotoPreview: null };
        }
        return item;
      })
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorValidacion("");

    const rutLimpio = rut.trim();
    if (!rutLimpio) {
      setErrorValidacion("El RUT del beneficiario es obligatorio.");
      return;
    }
    if (!nombre.trim()) {
      setErrorValidacion("Por favor ingrese su Nombre Completo.");
      return;
    }
    if (!telefono.trim()) {
      setErrorValidacion("Por favor ingrese su Teléfono de Contacto.");
      return;
    }

    if (recintosItems.length === 0) {
      setErrorValidacion("Debe registrar al menos un recinto afectado.");
      return;
    }

    for (let i = 0; i < recintosItems.length; i++) {
      const it = recintosItems[i];
      const nombreRecinto =
        it.recinto === "Otro" ? it.otroRecinto.trim() : it.recinto;

      if (!nombreRecinto) {
        setErrorValidacion(`Indique el nombre del Recinto ${i + 1}.`);
        return;
      }
      if (!it.observaciones.trim()) {
        setErrorValidacion(
          `Describa la falla en el Recinto ${i + 1} (${nombreRecinto}).`
        );
        return;
      }
      if (!it.foto) {
        setErrorValidacion(
          `Adjunte la fotografía del Recinto ${i + 1} (${nombreRecinto}).`
        );
        return;
      }
    }

    setEnviando(true);
    try {
      const formData = new FormData();
      formData.append("rut", rutLimpio);
      formData.append("nombre", nombre.trim());
      formData.append("telefono", telefono.trim());
      formData.append("email", email.trim());
      formData.append("comite_nombre", comite.trim());
      formData.append("vivienda_direccion", vivienda.trim());
      formData.append("urgencia", esUrgente ? "urgente" : "normal");

      const itemsPayload = recintosItems.map((it, idx) => ({
        recinto: it.recinto === "Otro" ? it.otroRecinto.trim() : it.recinto,
        observaciones: it.observaciones.trim(),
        foto_key: `item_foto_${idx}`,
      }));

      formData.append("items", JSON.stringify(itemsPayload));

      recintosItems.forEach((it, idx) => {
        if (it.foto) {
          formData.append(`item_foto_${idx}`, it.foto);
        }
      });

      const res = await api.post("/postventa/tickets/", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 120000,
      });

      setTicketCreado(res.data);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      console.error("Error al ingresar solicitud:", err);
      const msg =
        err.response?.data?.detail ||
        "No se pudo registrar la solicitud. Verifica tu conexión e intenta nuevamente.";
      setErrorValidacion(msg);
    } finally {
      setEnviando(false);
    }
  };

  if (ticketCreado) {
    return (
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded border border-emerald-300 bg-white text-emerald-700">
            <Check size={14} strokeWidth={2.5} />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Solicitud registrada correctamente
            </p>
            <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
              {ticketCreado.nombre}, tu requerimiento quedó ingresado con{" "}
              {ticketCreado.items?.length || 1} recinto(s) para revisión técnica.
            </p>
          </div>
        </div>

        <div className="rounded-md border border-slate-200 bg-slate-50/50 p-4 space-y-4">
          <div className="grid grid-cols-2 gap-4 border-b border-slate-200 pb-3">
            <div>
              <p className="text-[11px] font-medium text-slate-500">Código de solicitud</p>
              <p className="mt-0.5 font-mono text-base font-semibold text-[#1e3a5f]">
                {ticketCreado.codigo}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">RUT registrado</p>
              <p className="mt-0.5 font-mono text-base font-semibold text-slate-900">
                {ticketCreado.rut}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">
              Resumen de recintos ingresados
            </p>
            {ticketCreado.items && ticketCreado.items.length > 0 ? (
              ticketCreado.items.map((it, idx) => (
                <div
                  key={it.id || idx}
                  className="flex items-center gap-3 rounded border border-slate-200 bg-white p-2.5 text-sm"
                >
                  {it.foto && (
                    <img
                      src={it.foto}
                      alt={it.recinto}
                      className="h-12 w-12 rounded object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-slate-900 block text-xs">
                      {it.recinto}
                    </span>
                    <p className="text-slate-600 line-clamp-1 text-xs mt-0.5">
                      {it.observaciones}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-700">
                {ticketCreado.recinto || "Recinto registrado"}
              </div>
            )}
          </div>

          <p className="border-l-2 border-[#1e3a5f] pl-3 text-xs text-slate-600">
            Para revisar el avance o respuesta técnica más adelante, ingresa tu RUT en{" "}
            <strong className="text-slate-800">Consultar por RUT</strong>.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onIrAConsulta && onIrAConsulta(ticketCreado.rut)}
            className="min-h-[44px] flex-1 rounded-md bg-[#1e3a5f] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#172e4c] transition-colors"
          >
            Ver estado con mi RUT
          </button>
          <button
            type="button"
            onClick={() => {
              setTicketCreado(null);
              setEmail("");
              setRecintosItems([
                {
                  id: "item-1",
                  recinto: "Baño",
                  otroRecinto: "",
                  observaciones: "",
                  foto: null,
                  fotoPreview: null,
                  procesando: false,
                },
              ]);
            }}
            className="min-h-[44px] rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Ingresar otra solicitud
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="border-b border-slate-200 pb-3.5">
        <h2 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900">
          Formulario de Solicitud
        </h2>
        <p className="text-xs sm:text-[13px] text-slate-500 mt-1">
          Completa tus antecedentes y detalla cada recinto que requiera revisión técnica.
        </p>
      </div>

      {errorValidacion && (
        <div className="rounded-md border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 flex items-start gap-2.5">
          <AlertCircle size={17} className="shrink-0 text-rose-600 mt-0.5" />
          <span>{errorValidacion}</span>
        </div>
      )}

      {/* Paso 1: Antecedentes del Beneficiario */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-1.5">
          <span className="font-mono text-xs font-semibold text-[#1e3a5f]">01</span>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            Datos del propietario y vivienda
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              RUT del Beneficiario <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              autoCapitalize="characters"
              placeholder="12.345.678-9"
              value={rut}
              onChange={(e) => setRut(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none font-mono transition-colors"
            />
            <span className="text-[11px] text-slate-500 mt-1 block">
              Permite consultar el estado sin contraseña.
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Nombre Completo <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              autoComplete="name"
              placeholder="Nombres y apellidos"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none transition-colors"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Teléfono de Contacto <span className="text-rose-600">*</span>
            </label>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              placeholder="+56 9 1234 5678"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Correo Electrónico <span className="text-slate-400 font-normal">(opcional)</span>
            </label>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="nombre@correo.cl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none transition-colors"
            />
            <span className="text-[11px] text-slate-500 mt-1 block">
              Para enviarte copia de respaldo.
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Comité / Proyecto <span className="text-slate-400 font-normal">(opcional)</span>
            </label>
            <input
              type="text"
              placeholder="Nombre del comité"
              value={comite}
              onChange={(e) => setComite(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Dirección de la Vivienda
            </label>
            <input
              type="text"
              autoComplete="street-address"
              placeholder="Pasaje, número o lote"
              value={vivienda}
              onChange={(e) => setVivienda(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none transition-colors"
            />
          </div>
        </div>
      </div>

      {/* Paso 2: Recintos Afectados */}
      <div className="space-y-4 pt-1">
        <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#1e3a5f]">02</span>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
              Recintos afectados ({recintosItems.length})
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">
            Descripción y foto obligatorias
          </span>
        </div>

        <div className="space-y-4">
          {recintosItems.map((item, index) => (
            <div
              key={item.id}
              className="rounded-md border border-slate-200 bg-slate-50/70 p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                <span className="text-xs font-semibold text-[#1e3a5f]">
                  Recinto {index + 1}
                </span>

                {recintosItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => eliminarRecinto(item.id)}
                    className="inline-flex min-h-[32px] items-center gap-1 px-2 text-xs font-medium text-rose-600 hover:text-rose-800"
                  >
                    <Trash2 size={14} />
                    <span>Quitar</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Recinto <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={item.recinto}
                    onChange={(e) => actualizarRecinto(item.id, "recinto", e.target.value)}
                    className="mt-1.5 min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none"
                  >
                    {OPCIONES_RECINTOS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                </div>

                {item.recinto === "Otro" && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Nombre del recinto <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: Logia, bodega, pasillo"
                      value={item.otroRecinto}
                      onChange={(e) =>
                        actualizarRecinto(item.id, "otroRecinto", e.target.value)
                      }
                      className="mt-1.5 min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Observaciones de la falla <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Describe brevemente el problema (filtración, grieta, puerta descuadrada, etc.)"
                  value={item.observaciones}
                  onChange={(e) =>
                    actualizarRecinto(item.id, "observaciones", e.target.value)
                  }
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white p-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Fotografía de{" "}
                  {item.recinto === "Otro" ? item.otroRecinto || "este recinto" : item.recinto}{" "}
                  <span className="text-rose-600">*</span>
                </label>

                {item.procesando ? (
                  <div className="rounded-md border border-slate-300 bg-white p-4 text-center text-xs text-slate-600">
                    Optimizando fotografía...
                  </div>
                ) : !item.fotoPreview ? (
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const dropped = e.dataTransfer?.files?.[0];
                      if (dropped) handleFotoRecinto(item.id, dropped);
                    }}
                    className="rounded-md border border-dashed border-slate-300 bg-white p-3.5 text-center space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="flex min-h-[46px] items-center justify-center gap-2 rounded-md bg-[#1e3a5f] px-3 py-2 text-xs font-medium text-white cursor-pointer hover:bg-[#172e4c] active:opacity-90 transition-colors">
                        <Camera size={16} />
                        <span>Tomar foto con cámara</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={(e) => handleFotoRecinto(item.id, e.target.files?.[0])}
                          className="hidden"
                        />
                      </label>

                      <label className="flex min-h-[46px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50 active:bg-slate-100 transition-colors">
                        <span>Elegir de galería / archivo</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleFotoRecinto(item.id, e.target.files?.[0])}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      JPG, PNG o WEBP (también puedes arrastrar una imagen en computador)
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-white p-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={item.fotoPreview}
                        alt="Vista previa"
                        className="h-14 w-14 object-cover rounded border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-800 truncate">
                          {item.foto.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {Math.max(1, Math.round(item.foto.size / 1024))} KB · Lista
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => quitarFotoRecinto(item.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 size={13} />
                      <span>Quitar</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={agregarRecinto}
          className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-white py-2.5 px-4 text-sm font-medium text-[#1e3a5f] hover:border-[#1e3a5f] hover:bg-slate-50 transition-colors"
        >
          <Plus size={16} />
          <span>Agregar otro recinto afectado</span>
        </button>
      </div>

      {/* Urgencia */}
      <label className="flex items-start gap-3 rounded-md border border-slate-200 bg-slate-50/70 p-3.5 cursor-pointer hover:bg-slate-50 transition-colors">
        <input
          type="checkbox"
          checked={esUrgente}
          onChange={(e) => setEsUrgente(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-400 text-[#1e3a5f] focus:ring-[#1e3a5f]"
        />
        <span className="text-xs text-slate-700 leading-relaxed">
          Marcar como prioritario (filtración continua de agua potable o fuga en red de gas).
        </span>
      </label>

      <div className="space-y-2 pt-1">
        <button
          type="submit"
          disabled={enviando}
          className="min-h-[48px] w-full rounded-md bg-[#1e3a5f] px-4 py-3 text-sm font-semibold text-white hover:bg-[#172e4c] transition-colors disabled:opacity-50 shadow-2xs"
        >
          {enviando
            ? "Registrando solicitud..."
            : `Enviar solicitud (${recintosItems.length} recinto${
                recintosItems.length > 1 ? "s" : ""
              })`}
        </button>

        {enviando && esperaLarga && (
          <p className="text-center text-xs text-slate-600">
            Conectando con el servidor, esto puede tardar unos segundos. No cierres esta ventana.
          </p>
        )}
      </div>
    </form>
  );
}

/* =========================================================================
   CONSULTA PÚBLICA 100% POR RUT
   ========================================================================= */
function ConsultaPublica({ rutInicial = "" }) {
  const [busqueda, setBusqueda] = useState(rutInicial);
  const [resultados, setResultados] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [esperaLarga, setEsperaLarga] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!cargando) {
      setEsperaLarga(false);
      return;
    }
    const timer = setTimeout(() => setEsperaLarga(true), 4000);
    return () => clearTimeout(timer);
  }, [cargando]);

  const ejecutarConsulta = async (termino) => {
    const valor = termino.trim();
    if (!valor) return;

    setCargando(true);
    setErrorMsg("");
    try {
      const isCodigo = valor.toUpperCase().startsWith("PV-");
      const params = isCodigo ? { codigo: valor } : { rut: valor };
      const res = await api.get("/postventa/tickets/consultar/", { params });
      setResultados(res.data || []);
    } catch (err) {
      console.error("Error al consultar:", err);
      setErrorMsg("No fue posible consultar. Verifica tu RUT e intenta nuevamente.");
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (rutInicial) {
      setBusqueda(rutInicial);
      ejecutarConsulta(rutInicial);
    }
  }, [rutInicial]);

  const handleConsultar = (e) => {
    e.preventDefault();
    ejecutarConsulta(busqueda);
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-slate-200 pb-3.5">
        <h2 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900">
          Consultar estado de solicitudes
        </h2>
        <p className="text-xs sm:text-[13px] text-slate-500 mt-1">
          Ingresa tu RUT para revisar en qué etapa se encuentran tus requerimientos y el informe técnico.
        </p>
      </div>

      <form onSubmit={handleConsultar} className="flex flex-col sm:flex-row gap-2.5">
        <input
          type="text"
          autoCapitalize="characters"
          placeholder="Ingresa tu RUT (ej: 12.345.678-9)"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className="min-h-[44px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]/20 focus:outline-none font-mono"
        />
        <button
          type="submit"
          disabled={cargando || !busqueda.trim()}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-md bg-[#1e3a5f] px-5 py-2 text-sm font-medium text-white hover:bg-[#172e4c] transition-colors disabled:opacity-50"
        >
          <Search size={15} />
          <span>{cargando ? "Buscando..." : "Consultar"}</span>
        </button>
      </form>

      {cargando && esperaLarga && (
        <p className="text-xs text-slate-600">
          Conectando con el servidor, esto puede tardar unos segundos tras un periodo sin actividad.
        </p>
      )}

      {errorMsg && (
        <div className="rounded-md border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800 flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {resultados !== null && (
        <div className="mt-4 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2 text-xs text-slate-600">
            <span>
              {resultados.length === 0
                ? "Sin resultados"
                : `${resultados.length} solicitud(es) encontrada(s)`}
            </span>
            <span className="font-mono text-slate-400">{busqueda}</span>
          </div>

          {resultados.length === 0 ? (
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-600">
              <FileText size={24} className="mx-auto text-slate-400 mb-2" />
              <p className="font-medium text-slate-800">
                No hay solicitudes registradas para este RUT
              </p>
              <p className="text-slate-500 mt-1">
                Verifica que esté bien escrito o ingresa una nueva solicitud.
              </p>
            </div>
          ) : (
            resultados.map((t) => (
              <div
                key={t.id}
                className="rounded-md border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5 text-xs shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#1e3a5f]">
                      {t.codigo}
                    </span>
                    {t.urgencia === "urgente" && (
                      <span className="text-[11px] font-medium text-rose-700">
                        · Prioritario
                      </span>
                    )}
                  </div>
                  <EtiquetaEstado estado={t.estado} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-600">
                  <div>
                    <span className="text-slate-400 block text-[11px]">Beneficiario</span>
                    <strong className="text-slate-900 font-medium">{t.nombre}</strong> ({t.rut})
                  </div>
                  {(t.comite_nombre || t.vivienda_direccion) && (
                    <div>
                      <span className="text-slate-400 block text-[11px]">Dirección</span>
                      <span className="text-slate-800">
                        {t.comite_nombre ? `${t.comite_nombre} · ` : ""}
                        {t.vivienda_direccion || "Sin dirección"}
                      </span>
                    </div>
                  )}
                </div>

                {t.items && t.items.length > 0 ? (
                  <div className="space-y-2">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Recintos ({t.items.length})
                    </span>
                    {t.items.map((it, idx) => (
                      <div
                        key={it.id || idx}
                        className="rounded border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                      >
                        <span className="font-semibold text-slate-900 block">
                          {idx + 1}. {it.recinto}
                        </span>
                        <p className="text-xs text-slate-700 leading-relaxed">
                          {it.observaciones || "Sin observaciones"}
                        </p>
                        {it.foto && (
                          <a
                            href={it.foto}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2.5 rounded border border-slate-200 bg-white p-1.5 hover:bg-slate-50"
                          >
                            <img
                              src={it.foto}
                              alt={it.recinto}
                              className="h-12 w-12 object-cover rounded shrink-0"
                            />
                            <span className="text-xs font-medium text-[#1e3a5f] inline-flex items-center gap-1">
                              Ver fotografía <ExternalLink size={12} className="text-slate-400" />
                            </span>
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                    {t.recinto && (
                      <span className="font-semibold text-slate-900 block">{t.recinto}</span>
                    )}
                    <p className="text-xs text-slate-800 leading-relaxed">{t.descripcion}</p>
                    {t.foto && (
                      <a
                        href={t.foto}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2.5 rounded border border-slate-200 bg-white p-1.5 hover:bg-slate-50"
                      >
                        <img
                          src={t.foto}
                          alt="Foto adjunta"
                          className="h-12 w-12 object-cover rounded shrink-0"
                        />
                        <span className="text-xs font-medium text-[#1e3a5f] inline-flex items-center gap-1">
                          Ver fotografía <ExternalLink size={12} className="text-slate-400" />
                        </span>
                      </a>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-slate-400">
                  Ingresada el {formatearFecha(t.creado_en)}
                </p>

                {t.estado === "recibida" && (
                  <div className="border-l-2 border-amber-600 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    Solicitud recibida. En revisión para derivación a la constructora.
                  </div>
                )}

                {t.estado === "en_gestion" && (
                  <div className="border-l-2 border-[#1e3a5f] bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    En atención. Derivada a revisión técnica o programación de visita en terreno.
                  </div>
                )}

                {t.estado === "resuelta" && (
                  <div className="border-l-2 border-emerald-600 bg-slate-50 p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-900">
                      Resolución técnica
                    </p>
                    <p className="text-xs text-slate-800 leading-relaxed">
                      {t.respuesta_tecnica || "Trabajo finalizado."}
                    </p>
                    {(t.tecnico_responsable || t.fecha_resolucion) && (
                      <p className="text-[11px] text-slate-500">
                        {t.tecnico_responsable ? `Responsable: ${t.tecnico_responsable}` : ""}
                        {t.tecnico_responsable && t.fecha_resolucion ? " · " : ""}
                        {t.fecha_resolucion ? formatearFecha(t.fecha_resolucion) : ""}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function EtiquetaEstado({ estado }) {
  if (estado === "resuelta") {
    return <span className="text-xs font-semibold text-emerald-700">Resuelta</span>;
  }
  if (estado === "en_gestion") {
    return <span className="text-xs font-semibold text-[#1e3a5f]">En gestión</span>;
  }
  return <span className="text-xs font-semibold text-amber-700">Recibida</span>;
}

function formatearFecha(isoString) {
  if (!isoString) return "-";
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString("es-CL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return isoString;
  }
}
