import { useEffect, useState } from "react";
import {
  ExternalLink,
  FileText,
  LayoutGrid,
  List,
  Mail,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { api, despertarServidor, listFromResponse } from "../api/client.js";

export default function Postventa() {
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    despertarServidor();
    const interval = setInterval(() => {
      despertarServidor();
    }, 10 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const copiarEnlacePublico = () => {
    const url = `${window.location.origin}/postventa/solicitud`;
    navigator.clipboard.writeText(url);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  };

  return (
    <div className="space-y-5">
      {/* Encabezado Único */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-4">
        <div>
          <p className="text-[11px] font-medium text-slate-500">
            Área Técnica · SIGEP
          </p>
          <h1 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">
            Bandeja de Postventa
          </h1>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2">
          <button
            type="button"
            onClick={copiarEnlacePublico}
            className="min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            {copiado ? "Enlace copiado" : "Copiar enlace"}
          </button>
          <a
            href="/postventa/solicitud"
            target="_blank"
            rel="noreferrer"
            className="min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
          >
            <ExternalLink size={13} />
            <span>Portal público</span>
          </a>
        </div>
      </div>

      <BandejaEP />
    </div>
  );
}

function BandejaEP() {
  const [tickets, setTickets] = useState([]);
  const [totalTickets, setTotalTickets] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [totalPaginas, setTotalPaginas] = useState(1);
  const [vistaDesktop, setVistaDesktop] = useState("tarjetas"); // "tarjetas" | "tabla"
  const [metricas, setMetricas] = useState({
    total: 0,
    recibidas: 0,
    en_gestion: 0,
    resueltas: 0,
    urgentes: 0,
    pendientes_despacho: 0,
    despachados: 0,
  });
  const [loading, setLoading] = useState(true);
  const [filtroEstado, setFiltroEstado] = useState("");
  const [filtroUrgencia, setFiltroUrgencia] = useState("");
  const [filtroDespacho, setFiltroDespacho] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [constructoras, setConstructoras] = useState([]);
  const [ticketSeleccionado, setTicketSeleccionado] = useState(null);

  useEffect(() => {
    api
      .get("/postventa/constructoras/")
      .then((res) => setConstructoras(listFromResponse(res.data)))
      .catch(() => {});
  }, []);

  const cargarDatos = async (paginaObjetivo = pagina, busquedaOverride = null) => {
    setLoading(true);
    try {
      const qVal = busquedaOverride !== null ? busquedaOverride : busqueda;
      const params = { page: paginaObjetivo, page_size: 24 };
      if (filtroEstado) params.estado = filtroEstado;
      if (filtroUrgencia) params.urgencia = filtroUrgencia;
      if (filtroDespacho !== "") params.despachado = filtroDespacho;
      if (qVal.trim()) params.q = qVal.trim();

      const [resTickets, resMetricas] = await Promise.all([
        api.get("/postventa/tickets/", { params }),
        api.get("/postventa/tickets/resumen/"),
      ]);

      const lista = listFromResponse(resTickets.data);
      const count =
        typeof resTickets.data?.count === "number" ? resTickets.data.count : lista.length;
      setTickets(lista);
      setTotalTickets(count);
      setTotalPaginas(Math.max(1, Math.ceil(count / 24)));
      setMetricas(resMetricas.data || {});
    } catch (err) {
      console.error("Error cargando tickets de postventa:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPagina(1);
    cargarDatos(1);
  }, [filtroEstado, filtroUrgencia, filtroDespacho]);

  const handleBuscar = (e) => {
    e.preventDefault();
    setPagina(1);
    cargarDatos(1);
  };

  const limpiarFiltros = () => {
    setBusqueda("");
    setFiltroEstado("");
    setFiltroUrgencia("");
    setFiltroDespacho("");
    setPagina(1);
    cargarDatos(1, "");
  };

  const cambiarPagina = (nuevaPagina) => {
    if (nuevaPagina < 1 || nuevaPagina > totalPaginas) return;
    setPagina(nuevaPagina);
    cargarDatos(nuevaPagina);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const hayFiltrosActivos =
    Boolean(busqueda.trim()) ||
    Boolean(filtroEstado) ||
    Boolean(filtroUrgencia) ||
    filtroDespacho !== "";

  return (
    <div className="space-y-4">
      {/* Resumen de Métricas */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-medium text-slate-500">Total solicitudes</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900">
            {metricas.total || 0}
          </p>
        </div>
        <div className="rounded border border-slate-200 bg-white p-3">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-slate-500">Pendientes</span>
            {metricas.urgentes > 0 && (
              <span className="text-[11px] font-medium text-rose-700">
                {metricas.urgentes} urgente{metricas.urgentes > 1 ? "s" : ""}
              </span>
            )}
          </div>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900">
            {metricas.recibidas || 0}
          </p>
        </div>
        <div className="rounded border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-medium text-slate-500">En atención</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900">
            {metricas.en_gestion || 0}
          </p>
        </div>
        <div className="rounded border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-medium text-slate-500">Finalizadas</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900">
            {metricas.resueltas || 0}
          </p>
        </div>
      </div>

      {/* Búsqueda y Filtros: compacto en 1 fila en escritorio, cómodo en móvil */}
      <div className="rounded border border-slate-200 bg-white p-3 space-y-2.5 lg:space-y-0 lg:flex lg:items-center lg:gap-2.5">
        <form onSubmit={handleBuscar} className="flex flex-1 gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              size={15}
            />
            <input
              type="text"
              placeholder="Buscar por RUT, nombre, código o dirección..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] sm:min-h-[34px] rounded bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
          >
            Buscar
          </button>
        </form>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:items-center lg:gap-2">
          <select
            value={filtroDespacho}
            onChange={(e) => setFiltroDespacho(e.target.value)}
            className="min-h-[42px] sm:min-h-[34px] w-full lg:w-auto rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Envíos ({metricas.total || 0})</option>
            <option value="0">Por aprobar ({metricas.pendientes_despacho ?? 0})</option>
            <option value="1">Despachados ({metricas.despachados ?? 0})</option>
          </select>

          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            className="min-h-[42px] sm:min-h-[34px] w-full lg:w-auto rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Todos los estados</option>
            <option value="recibida">Pendientes</option>
            <option value="en_gestion">En atención</option>
            <option value="resuelta">Finalizadas</option>
          </select>

          <select
            value={filtroUrgencia}
            onChange={(e) => setFiltroUrgencia(e.target.value)}
            className="min-h-[42px] sm:min-h-[34px] w-full lg:w-auto rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Todas las prioridades</option>
            <option value="urgente">Solo urgentes</option>
            <option value="normal">Normal</option>
          </select>

          <div className="hidden lg:flex items-center rounded border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setVistaDesktop("tarjetas")}
              title="Vista de tarjetas"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
                vistaDesktop === "tarjetas"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <LayoutGrid size={13} />
              <span>Tarjetas</span>
            </button>
            <button
              type="button"
              onClick={() => setVistaDesktop("tabla")}
              title="Vista de tabla compacta"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
                vistaDesktop === "tabla"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <List size={13} />
              <span>Tabla</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => cargarDatos(pagina)}
            title="Recargar listado"
            className="min-h-[42px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-xs text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span className="lg:hidden">Actualizar</span>
          </button>

          {hayFiltrosActivos && (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="min-h-[42px] sm:min-h-[34px] rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Limpiar
            </button>
          )}
        </div>
      </div>

      {/* Listado de Solicitudes */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-slate-700 border-t-transparent" />
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded border border-dashed border-slate-300 bg-white py-12 text-center">
          <FileText size={24} className="mx-auto text-slate-300" />
          <p className="mt-2 text-xs font-medium text-slate-600">Sin registros</p>
          <p className="text-xs text-slate-400">
            No se encontraron solicitudes con los filtros aplicados.
          </p>
        </div>
      ) : (
        <>
          {/* Vista Tabla compacta solo en escritorio si se selecciona */}
          {vistaDesktop === "tabla" && (
            <div className="hidden lg:block overflow-x-auto rounded border border-slate-200 bg-white">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5">Código</th>
                    <th className="px-3.5 py-2.5">Beneficiario</th>
                    <th className="px-3.5 py-2.5">Dirección / Comité</th>
                    <th className="px-3.5 py-2.5">Recintos y falla</th>
                    <th className="px-3.5 py-2.5">Estado</th>
                    <th className="px-3.5 py-2.5">Constructora</th>
                    <th className="px-3.5 py-2.5">Ingreso</th>
                    <th className="px-3.5 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tickets.map((t) => {
                    const listaRecintos =
                      t.recintos && t.recintos.length > 0
                        ? t.recintos
                        : t.recinto
                        ? t.recinto.split(",").map((s) => s.trim()).filter(Boolean)
                        : [];

                    return (
                      <tr
                        key={t.id}
                        onClick={() => setTicketSeleccionado(t)}
                        className="cursor-pointer hover:bg-slate-50 transition-colors"
                      >
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <span className="font-mono font-semibold text-slate-900">
                            {t.codigo}
                          </span>
                          {t.urgencia === "urgente" && (
                            <span className="block text-[10px] font-medium text-rose-700">
                              Urgente
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <p className="font-medium text-slate-900">{t.nombre}</p>
                          <p className="font-mono text-[11px] text-slate-500">{t.rut}</p>
                        </td>
                        <td className="px-3.5 py-2.5 max-w-[200px]">
                          <p className="text-slate-800 truncate">
                            {t.vivienda_direccion || "Sin dirección"}
                          </p>
                          {t.comite_nombre && (
                            <p className="text-[11px] text-slate-500 truncate">
                              {t.comite_nombre}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 max-w-[260px]">
                          {listaRecintos.length > 0 && (
                            <p className="font-medium text-slate-800 truncate">
                              {listaRecintos.join(", ")}
                            </p>
                          )}
                          <p className="text-slate-600 line-clamp-1">{t.descripcion}</p>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <EtiquetaEstado estado={t.estado} />
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          {t.despachado_constructora ? (
                            <span className="font-medium text-emerald-700">
                              Despachado
                            </span>
                          ) : (
                            <span className="font-medium text-amber-700">
                              Por aprobar
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-500">
                          {formatearFecha(t.creado_en)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <span className="font-medium text-slate-800 hover:underline">
                            Gestionar
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Vista Tarjetas (siempre en móvil/tablet, o en escritorio cuando vistaDesktop === "tarjetas") */}
          <div
            className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-3 ${
              vistaDesktop === "tabla" ? "lg:hidden" : ""
            }`}
          >
            {tickets.map((t) => {
              const listaRecintos =
                t.recintos && t.recintos.length > 0
                  ? t.recintos
                  : t.recinto
                  ? t.recinto.split(",").map((s) => s.trim()).filter(Boolean)
                  : [];

              return (
                <div
                  key={t.id}
                  onClick={() => setTicketSeleccionado(t)}
                  className="cursor-pointer rounded border border-slate-200 bg-white p-4 transition-colors hover:border-slate-400 active:bg-slate-50 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {t.codigo}
                        </span>
                        {t.urgencia === "urgente" && (
                          <span className="text-[11px] font-medium text-rose-700">
                            · Urgente
                          </span>
                        )}
                      </div>
                      <EtiquetaEstado estado={t.estado} />
                    </div>

                    <div className="mt-2.5">
                      <p className="text-sm font-semibold text-slate-900 line-clamp-1">
                        {t.nombre}
                      </p>
                      <p className="text-xs font-mono text-slate-500">RUT: {t.rut}</p>
                      {(t.comite_nombre || t.vivienda_direccion) && (
                        <p className="mt-1 text-xs text-slate-600 line-clamp-1">
                          {t.comite_nombre ? `${t.comite_nombre} · ` : ""}
                          {t.vivienda_direccion || "Sin dirección"}
                        </p>
                      )}
                    </div>

                    <div className="mt-2.5 rounded border border-slate-100 bg-slate-50/70 p-2.5 text-xs space-y-1">
                      {listaRecintos.length > 0 && (
                        <p className="font-medium text-slate-800 line-clamp-1">
                          {listaRecintos.join(", ")}
                        </p>
                      )}
                      <p className="text-slate-600 line-clamp-2 leading-relaxed">
                        {t.descripcion}
                      </p>
                    </div>

                    {t.respuesta_tecnica && (
                      <div className="mt-2.5 border-l-2 border-emerald-600 bg-slate-50 px-2.5 py-1.5 text-xs">
                        <p className="font-medium text-slate-800">Resolución registrada</p>
                        <p className="text-slate-600 line-clamp-2 mt-0.5">
                          {t.respuesta_tecnica}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono">{formatearFecha(t.creado_en)}</span>
                      {t.despachado_constructora ? (
                        <span className="font-medium text-emerald-700">· Despachado</span>
                      ) : (
                        <span className="font-medium text-amber-700">· Por aprobar</span>
                      )}
                    </div>
                    <span className="text-slate-800 font-medium">Gestionar</span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Paginación */}
      {!loading && totalTickets > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 rounded border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          <span>
            Mostrando <strong>{tickets.length}</strong> de{" "}
            <strong>{totalTickets}</strong> solicitud(es)
            {totalPaginas > 1 ? ` · Página ${pagina} de ${totalPaginas}` : ""}
          </span>
          {totalPaginas > 1 && (
            <div className="grid grid-cols-2 sm:flex w-full sm:w-auto items-center gap-2">
              <button
                type="button"
                disabled={pagina <= 1}
                onClick={() => cambiarPagina(pagina - 1)}
                className="min-h-[40px] sm:min-h-[32px] rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={pagina >= totalPaginas}
                onClick={() => cambiarPagina(pagina + 1)}
                className="min-h-[40px] sm:min-h-[32px] rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Siguiente
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal de Gestión */}
      {ticketSeleccionado && (
        <ModalGestionTicket
          ticket={ticketSeleccionado}
          constructoras={constructoras}
          onClose={() => setTicketSeleccionado(null)}
          onGuardado={(ticketActualizado) => {
            setTickets((prev) =>
              prev.map((t) => (t.id === ticketActualizado.id ? ticketActualizado : t))
            );
            setTicketSeleccionado(ticketActualizado);
            cargarDatos(pagina);
          }}
          onEliminado={(ticketIdEliminado) => {
            setTickets((prev) => prev.filter((t) => t.id !== ticketIdEliminado));
            setTicketSeleccionado(null);
            cargarDatos(pagina);
          }}
        />
      )}
    </div>
  );
}

function ModalGestionTicket({ ticket, constructoras = [], onClose, onGuardado, onEliminado }) {
  const [estado, setEstado] = useState(ticket.estado || "recibida");
  const [urgencia, setUrgencia] = useState(ticket.urgencia || "normal");
  const [respuesta, setRespuesta] = useState(ticket.respuesta_tecnica || "");
  const [tecnico, setTecnico] = useState(ticket.tecnico_responsable || "");
  const [guardando, setGuardando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [despachando, setDespachando] = useState(false);
  const rawDestino = String(ticket.correo_constructora_destino || "");
  const [paraRaw, ccRaw] = rawDestino.split("(CC:");
  const paraInicial = (paraRaw || "").split(",")[0]?.trim() || "";
  const ccIniciales = (ccRaw || "")
    .replace(")", "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const [correoPara, setCorreoPara] = useState(paraInicial);
  const [modoParaManual, setModoParaManual] = useState(() => {
    if (!paraInicial) return false;
    return !constructoras.some((c) => c.email.toLowerCase() === paraInicial.toLowerCase());
  });
  const [ccSeleccionados, setCcSeleccionados] = useState(() => {
    const catalogo = new Set(constructoras.map((c) => c.email.toLowerCase()));
    return ccIniciales.filter((e) => catalogo.has(e.toLowerCase()));
  });
  const [ccManuales, setCcManuales] = useState(() => {
    const catalogo = new Set(constructoras.map((c) => c.email.toLowerCase()));
    return ccIniciales.filter((e) => !catalogo.has(e.toLowerCase())).join(", ");
  });
  const [comentarioDespacho, setComentarioDespacho] = useState("");
  const [archivosAdjuntos, setArchivosAdjuntos] = useState([]);
  const [mensajeExito, setMensajeExito] = useState("");
  const [errorDespacho, setErrorDespacho] = useState("");

  const toggleCc = (email) => {
    setCcSeleccionados((prev) =>
      prev.includes(email) ? prev.filter((item) => item !== email) : [...prev, email]
    );
  };

  const listaCcFinal = (() => {
    const paraLower = correoPara.trim().toLowerCase();
    const manuales = ccManuales
      .replace(/;/g, ",")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.includes("@"));
    return Array.from(new Set([...ccSeleccionados, ...manuales])).filter(
      (e) => e.toLowerCase() !== paraLower
    );
  })();

  // Cerrar rápido con tecla Escape en escritorio
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleDespacharConstructora = async (forzar = false) => {
    setDespachando(true);
    setErrorDespacho("");
    setMensajeExito("");
    try {
      let payload;
      if (archivosAdjuntos.length > 0) {
        const fd = new FormData();
        fd.append("destinatario", correoPara.trim());
        listaCcFinal.forEach((email) => fd.append("cc", email));
        fd.append("comentario_ep", comentarioDespacho.trim());
        fd.append("forzar", forzar ? "true" : "false");
        archivosAdjuntos.forEach((file) => fd.append("adjuntos", file));
        payload = fd;
      } else {
        payload = {
          destinatario: correoPara.trim(),
          cc: listaCcFinal,
          comentario_ep: comentarioDespacho.trim(),
          forzar,
        };
      }
      const res = await api.post(
        `/postventa/tickets/${ticket.id}/despachar_constructora/`,
        payload
      );
      setEstado(res.data.estado);
      setArchivosAdjuntos([]);
      setMensajeExito(
        `Visto bueno registrado y enviado por correo a ${
          res.data.correo_constructora_destino || "la constructora"
        }.`
      );
      if (onGuardado) onGuardado(res.data);
    } catch (err) {
      console.error("Error despachando ticket:", err);
      setErrorDespacho(
        err.response?.data?.detail ||
          "No fue posible enviar el correo a la constructora. Verifica la configuración de correo."
      );
    } finally {
      setDespachando(false);
    }
  };

  const handleEliminarTicket = async () => {
    if (
      !window.confirm(
        `¿Eliminar definitivamente el ticket ${ticket.codigo} de ${ticket.nombre}? Se borrarán también sus recintos y fotografías asociadas.`
      )
    ) {
      return;
    }
    setEliminando(true);
    try {
      await api.delete(`/postventa/tickets/${ticket.id}/`);
      if (onEliminado) onEliminado(ticket.id);
    } catch (err) {
      console.error("Error eliminando ticket:", err);
      alert(err.response?.data?.detail || "No fue posible eliminar el ticket.");
    } finally {
      setEliminando(false);
    }
  };

  const handleGuardar = async (e) => {
    e.preventDefault();
    setGuardando(true);
    setMensajeExito("");
    try {
      const res = await api.patch(`/postventa/tickets/${ticket.id}/`, {
        estado,
        urgencia,
        respuesta_tecnica: respuesta,
        tecnico_responsable: tecnico,
      });

      setMensajeExito("Resolución guardada correctamente.");
      if (onGuardado) onGuardado(res.data);
      setTimeout(() => {
        setMensajeExito("");
      }, 2500);
    } catch (err) {
      console.error("Error guardando ticket:", err);
      alert("No fue posible guardar la solicitud.");
    } finally {
      setGuardando(false);
    }
  };

  const numeroLimpio = ticket.telefono ? ticket.telefono.replace(/[^0-9]/g, "") : "";
  const whatsappUrl = numeroLimpio
    ? `https://wa.me/${
        numeroLimpio.startsWith("56") ? numeroLimpio : "56" + numeroLimpio
      }?text=Estimado(a)%20${encodeURIComponent(
        ticket.nombre
      )},%20le%20escribimos%20desde%20la%20Entidad%20Patrocinante%20respecto%20a%20su%20solicitud%20${
        ticket.codigo
      }.`
    : null;

  const listaRecintos =
    ticket.items && ticket.items.length > 0
      ? ticket.items.map((it) => it.recinto)
      : ticket.recintos && ticket.recintos.length > 0
      ? ticket.recintos
      : ticket.recinto
      ? ticket.recinto.split(",").map((s) => s.trim()).filter(Boolean)
      : [];

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4 overflow-y-auto"
    >
      <div className="relative w-full max-w-xl lg:max-w-5xl rounded-t-lg sm:rounded-lg bg-white p-4 sm:p-6 shadow-xl max-h-[94vh] sm:max-h-[90vh] overflow-y-auto border border-slate-200">
        {/* Cabecera Modal */}
        <div className="flex items-start justify-between border-b border-slate-200 pb-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-slate-900">
                {ticket.codigo}
              </span>
              <EtiquetaEstado estado={estado} />
              {urgencia === "urgente" && (
                <span className="text-xs font-medium text-rose-700">· Urgente</span>
              )}
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900">
              {ticket.nombre}
            </h2>
            <p className="text-xs font-mono text-slate-500">
              RUT: {ticket.rut} · {formatearFecha(ticket.creado_en)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-[40px] min-w-[40px] sm:min-h-[32px] sm:min-w-[32px] inline-flex items-center justify-center rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        {/* En escritorio: 2 columnas (antecedentes y fotos a la izquierda, despacho y resolución a la derecha) */}
        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Columna Izquierda: Antecedentes + Recintos y Fotos */}
          <div className="space-y-4 lg:col-span-7">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded border border-slate-200 bg-slate-50/70 p-3 text-xs">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Ubicación</p>
                <p className="text-slate-900 font-medium mt-0.5">
                  {ticket.comite_nombre ? `${ticket.comite_nombre} · ` : ""}
                  {ticket.vivienda_direccion || "Sin dirección"}
                </p>
                {listaRecintos.length > 0 && (
                  <p className="mt-1 text-slate-600">
                    Recintos: {listaRecintos.join(", ")}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-[11px] font-medium text-slate-500">Contacto</p>
                <div className="flex flex-wrap items-center gap-3">
                  {ticket.telefono ? (
                    <a
                      href={`tel:${ticket.telefono}`}
                      className="font-medium text-slate-900 underline"
                    >
                      {ticket.telefono}
                    </a>
                  ) : (
                    <span className="text-slate-600">Sin teléfono</span>
                  )}
                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-emerald-700 underline"
                    >
                      WhatsApp
                    </a>
                  )}
                </div>
                {ticket.email && (
                  <a
                    href={`mailto:${ticket.email}`}
                    className="text-slate-600 hover:text-slate-900 underline block break-all"
                  >
                    {ticket.email}
                  </a>
                )}
              </div>
            </div>

            {ticket.items && ticket.items.length > 0 ? (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">
                  Recintos reportados ({ticket.items.length})
                </p>
                <div className="space-y-2.5">
                  {ticket.items.map((it, idx) => (
                    <div
                      key={it.id || idx}
                      className="rounded border border-slate-200 bg-slate-50/60 p-3 text-xs space-y-2"
                    >
                      <p className="font-semibold text-slate-900">
                        {idx + 1}. {it.recinto}
                      </p>
                      <p className="text-slate-800 leading-relaxed">
                        {it.observaciones || "Sin observaciones específicas"}
                      </p>
                      {it.foto && (
                        <a
                          href={it.foto}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-3 rounded border border-slate-200 bg-white p-1.5 hover:bg-slate-50"
                        >
                          <img
                            src={it.foto}
                            alt={it.recinto}
                            className="h-16 w-16 lg:h-20 lg:w-20 object-cover rounded shrink-0"
                          />
                          <span className="text-xs font-medium text-slate-700 inline-flex items-center gap-1 pr-2">
                            Abrir fotografía completa{" "}
                            <ExternalLink size={12} className="text-slate-400" />
                          </span>
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div>
                  <p className="text-xs font-medium text-slate-500">Descripción del caso</p>
                  <div className="mt-1 rounded border border-slate-200 bg-white p-3 text-xs text-slate-800 leading-relaxed">
                    {ticket.descripcion}
                  </div>
                </div>

                {ticket.foto && (
                  <div>
                    <p className="text-xs font-medium text-slate-500">Fotografía adjunta</p>
                    <a
                      href={ticket.foto}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 block overflow-hidden rounded border border-slate-200 bg-slate-50"
                    >
                      <img
                        src={ticket.foto}
                        alt="Foto de la falla"
                        className="max-h-64 object-contain w-full"
                      />
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Columna Derecha: Visto Bueno / Despacho + Resolución Técnica */}
          <div className="space-y-4 lg:col-span-5">
            {/* Visto Bueno Profesional y Despacho a Constructora */}
            <div className="rounded border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Mail size={14} className="text-slate-700" />
                  <p className="text-xs font-semibold text-slate-800">
                    Visto bueno y despacho
                  </p>
                </div>
                {ticket.despachado_constructora ? (
                  <span className="text-xs font-semibold text-emerald-700">
                    Despachado
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-700">
                    Por aprobar
                  </span>
                )}
              </div>

              {ticket.despachado_constructora && (
                <p className="border-l-2 border-emerald-600 bg-white px-2.5 py-1.5 text-xs text-slate-700">
                  Enviado el{" "}
                  <strong>{formatearFecha(ticket.fecha_despacho_constructora)}</strong> a{" "}
                  <span className="font-mono break-all">
                    {ticket.correo_constructora_destino || "constructora"}
                  </span>
                  {ticket.despachado_por ? ` por ${ticket.despachado_por}` : ""}.
                </p>
              )}

              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    Para:
                  </label>
                  <select
                    value={modoParaManual ? "__manual__" : correoPara}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__manual__") {
                        setModoParaManual(true);
                        setCorreoPara("");
                      } else {
                        setModoParaManual(false);
                        setCorreoPara(val);
                      }
                    }}
                    className="mt-1 min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="">Predeterminado del sistema</option>
                    {constructoras.map((c) => (
                      <option key={c.id} value={c.email}>
                        {c.nombre} ({c.email})
                      </option>
                    ))}
                    <option value="__manual__">Otro correo manual...</option>
                  </select>
                  {modoParaManual && (
                    <input
                      type="email"
                      inputMode="email"
                      placeholder="correo@constructora.cl"
                      value={correoPara}
                      onChange={(e) => setCorreoPara(e.target.value)}
                      className="mt-1.5 min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                      CC: ({listaCcFinal.length})
                    </label>
                    {constructoras.filter((c) => c.email.toLowerCase() !== correoPara.trim().toLowerCase()).length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const disponibles = constructoras
                            .filter((c) => c.email.toLowerCase() !== correoPara.trim().toLowerCase())
                            .map((c) => c.email);
                          if (ccSeleccionados.length >= disponibles.length) {
                            setCcSeleccionados([]);
                          } else {
                            setCcSeleccionados(disponibles);
                          }
                        }}
                        className="text-[11px] font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
                      >
                        {ccSeleccionados.length > 0 ? "Limpiar CC" : "Marcar todos"}
                      </button>
                    )}
                  </div>

                  {constructoras.length > 0 && (
                    <div className="mt-1 max-h-32 overflow-y-auto space-y-1 rounded border border-slate-200 bg-white p-1.5">
                      {constructoras
                        .filter((c) => c.email.toLowerCase() !== correoPara.trim().toLowerCase())
                        .map((c) => {
                          const checked = ccSeleccionados.includes(c.email);
                          return (
                            <label
                              key={c.id}
                              className={`flex items-center gap-2 rounded px-2 py-1 text-xs cursor-pointer transition-colors ${
                                checked ? "bg-emerald-50 text-emerald-950" : "hover:bg-slate-50 text-slate-700"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCc(c.email)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                              />
                              <span className="font-medium truncate">{c.nombre}</span>
                              <span className="ml-auto font-mono text-[11px] text-slate-500 truncate">
                                {c.email}
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  )}

                  <input
                    type="text"
                    placeholder="CC adicionales separados por coma (opcional)"
                    value={ccManuales}
                    onChange={(e) => setCcManuales(e.target.value)}
                    className="mt-1.5 min-h-[38px] sm:min-h-[32px] w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Nota de visto bueno (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: Aprobado para reparación en garantía"
                    value={comentarioDespacho}
                    onChange={(e) => setComentarioDespacho(e.target.value)}
                    className="mt-1 min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Adjuntar documentos (Acta PDF, Word, etc.)
                    </label>
                    {archivosAdjuntos.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setArchivosAdjuntos([])}
                        className="text-[11px] text-slate-500 hover:text-slate-800 underline cursor-pointer"
                      >
                        Quitar todos
                      </button>
                    )}
                  </div>
                  <label className="mt-1 flex items-center justify-center gap-1.5 rounded border border-dashed border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-slate-900 hover:bg-slate-50 transition-colors cursor-pointer">
                    <Paperclip size={13} className="text-slate-500" />
                    <span>Seleccionar PDF, Word o archivos...</span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                      onChange={(e) => {
                        const nuevos = Array.from(e.target.files || []);
                        if (nuevos.length > 0) {
                          setArchivosAdjuntos((prev) => [...prev, ...nuevos]);
                        }
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  </label>
                  {archivosAdjuntos.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      {archivosAdjuntos.map((file, idx) => (
                        <div
                          key={`${file.name}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px]"
                        >
                          <span className="inline-flex items-center gap-1.5 text-slate-800 truncate">
                            <FileText size={12} className="shrink-0 text-slate-500" />
                            <span className="truncate font-medium">{file.name}</span>
                            <span className="text-slate-400 font-mono shrink-0">
                              ({(file.size / 1024).toFixed(0)} KB)
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setArchivosAdjuntos((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Quitar archivo"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {errorDespacho && (
                <div className="rounded border border-rose-300 bg-rose-50 px-2.5 py-2 text-xs text-rose-700">
                  {errorDespacho}
                </div>
              )}

              {!ticket.despachado_constructora ? (
                <button
                  type="button"
                  disabled={despachando}
                  onClick={() => handleDespacharConstructora(false)}
                  className="min-h-[44px] sm:min-h-[36px] w-full inline-flex items-center justify-center gap-1.5 rounded bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                >
                  <Send size={13} />
                  <span>
                    {despachando
                      ? "Enviando correo..."
                      : "Dar visto bueno y despachar a constructora"}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={despachando}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Este ticket ya fue enviado a la constructora. ¿Deseas reenviarlo por correo?"
                      )
                    ) {
                      handleDespacharConstructora(true);
                    }
                  }}
                  className="min-h-[44px] sm:min-h-[36px] w-full inline-flex items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors"
                >
                  <Send size={13} />
                  <span>
                    {despachando ? "Reenviando..." : "Reenviar correo a constructora"}
                  </span>
                </button>
              )}
            </div>

            {/* Resolución Técnica */}
            <form
              onSubmit={handleGuardar}
              className="rounded border border-slate-200 bg-white p-3.5 space-y-3"
            >
              <p className="text-xs font-semibold text-slate-800">
                Resolución técnica
              </p>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Estado
                  </label>
                  <select
                    value={estado}
                    onChange={(e) => setEstado(e.target.value)}
                    className="mt-1 min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="recibida">Pendiente</option>
                    <option value="en_gestion">En atención</option>
                    <option value="resuelta">Finalizada</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Prioridad
                  </label>
                  <select
                    value={urgencia}
                    onChange={(e) => setUrgencia(e.target.value)}
                    className="mt-1 min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="normal">Normal</option>
                    <option value="urgente">Urgente</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Responsable o cuadrilla
                </label>
                <input
                  type="text"
                  placeholder="Ej: Técnico EP / Constructora"
                  value={tecnico}
                  onChange={(e) => setTecnico(e.target.value)}
                  className="mt-1 min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Resolución técnica (visible al beneficiario)
                </label>
                <textarea
                  rows={3}
                  placeholder="Detalle de la solución o constatación técnica..."
                  value={respuesta}
                  onChange={(e) => setRespuesta(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white p-2.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none placeholder:text-slate-400 leading-relaxed"
                />
              </div>

              {mensajeExito && (
                <div className="border-l-2 border-emerald-600 bg-slate-50 px-3 py-2 text-xs font-medium text-emerald-800">
                  {mensajeExito}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={eliminando || guardando}
                  onClick={handleEliminarTicket}
                  className="min-h-[44px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 transition-colors"
                >
                  <Trash2 size={13} />
                  <span>{eliminando ? "Eliminando..." : "Eliminar"}</span>
                </button>

                <div className="grid grid-cols-2 sm:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-[34px] rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Cerrar
                  </button>
                  <button
                    type="submit"
                    disabled={guardando || eliminando}
                    className="min-h-[44px] sm:min-h-[34px] rounded bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
                  >
                    {guardando ? "Guardando..." : "Guardar"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

function EtiquetaEstado({ estado }) {
  if (estado === "resuelta") {
    return <span className="text-[11px] font-semibold text-emerald-700">Finalizada</span>;
  }
  if (estado === "en_gestion") {
    return <span className="text-[11px] font-semibold text-blue-700">En atención</span>;
  }
  return <span className="text-[11px] font-semibold text-amber-700">Pendiente</span>;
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
