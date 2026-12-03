import { useEffect, useState } from "react";
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Filter,
  Home,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { api, listFromResponse } from "../api/client.js";

export default function Postventa() {
  const [copiado, setCopiado] = useState(false);

  const copiarEnlacePublico = () => {
    const url = `${window.location.origin}/postventa/solicitud`;
    navigator.clipboard.writeText(url);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Encabezado Interno para el Equipo EP */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200/80 pb-5">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Área Técnica
          </span>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900">
            Bandeja de Postventa
          </h1>
        </div>

        {/* Acceso y copiado de enlace para vecinos */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copiarEnlacePublico}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            {copiado ? "Enlace copiado" : "Copiar enlace"}
          </button>
          <a
            href="/postventa/solicitud"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white shadow-2xs hover:bg-slate-800 transition-colors"
          >
            <ExternalLink size={13} /> Portal público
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
  const [ticketSeleccionado, setTicketSeleccionado] = useState(null);

  const cargarDatos = async (paginaObjetivo = pagina) => {
    setLoading(true);
    try {
      const params = { page: paginaObjetivo, page_size: 24 };
      if (filtroEstado) params.estado = filtroEstado;
      if (filtroUrgencia) params.urgencia = filtroUrgencia;
      if (filtroDespacho !== "") params.despachado = filtroDespacho;
      if (busqueda.trim()) params.q = busqueda.trim();

      const [resTickets, resMetricas] = await Promise.all([
        api.get("/postventa/tickets/", { params }),
        api.get("/postventa/tickets/resumen/"),
      ]);

      const lista = listFromResponse(resTickets.data);
      const count = typeof resTickets.data?.count === "number" ? resTickets.data.count : lista.length;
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

  const cambiarPagina = (nuevaPagina) => {
    if (nuevaPagina < 1 || nuevaPagina > totalPaginas) return;
    setPagina(nuevaPagina);
    cargarDatos(nuevaPagina);
  };

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
          SIGEP · Área Técnica
        </p>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">
          Gestión de Postventa Habitacional
        </h1>
      </div>

      {/* Tarjetas de Métricas - Estilo Linear */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200/90 bg-white p-3.5 shadow-2xs">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Total Solicitudes</p>
          <p className="mt-1 font-mono text-xl font-semibold tracking-tight text-slate-900">{metricas.total || 0}</p>
        </div>
        <div className="rounded-lg border border-slate-200/90 bg-white p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Pendientes
            </span>
            {metricas.urgentes > 0 && (
              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 border border-rose-200">
                {metricas.urgentes} urgentes
              </span>
            )}
          </div>
          <p className="mt-1 font-mono text-xl font-semibold tracking-tight text-slate-900">{metricas.recibidas || 0}</p>
        </div>
        <div className="rounded-lg border border-slate-200/90 bg-white p-3.5 shadow-2xs">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-500" /> En Atención
          </span>
          <p className="mt-1 font-mono text-xl font-semibold tracking-tight text-slate-900">{metricas.en_gestion || 0}</p>
        </div>
        <div className="rounded-lg border border-slate-200/90 bg-white p-3.5 shadow-2xs">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Finalizadas
          </span>
          <p className="mt-1 font-mono text-xl font-semibold tracking-tight text-slate-900">{metricas.resueltas || 0}</p>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="flex flex-col gap-2.5 rounded-lg border border-slate-200/90 bg-white p-2.5 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <form onSubmit={handleBuscar} className="relative flex-1">
          <Search className="absolute left-2.5 top-2 text-slate-400" size={15} />
          <input
            type="text"
            placeholder="Buscar por RUT, nombre, código, casa o problema..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="w-full rounded-md border border-slate-200 bg-slate-50/60 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-slate-800 focus:bg-white focus:outline-hidden transition-colors"
          />
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filtroDespacho}
            onChange={(e) => setFiltroDespacho(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-slate-800 focus:outline-hidden"
          >
            <option value="">Todos los envíos ({metricas.total || 0})</option>
            <option value="0">Por aprobar y despachar ({metricas.pendientes_despacho ?? 0})</option>
            <option value="1">Ya despachados ({metricas.despachados ?? 0})</option>
          </select>

          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-slate-800 focus:outline-hidden"
          >
            <option value="">Todos los estados</option>
            <option value="recibida">Pendientes</option>
            <option value="en_gestion">En atención</option>
            <option value="resuelta">Finalizadas</option>
          </select>

          <select
            value={filtroUrgencia}
            onChange={(e) => setFiltroUrgencia(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-slate-800 focus:outline-hidden"
          >
            <option value="">Todas las prioridades</option>
            <option value="urgente">Solo urgentes</option>
            <option value="normal">Normal</option>
          </select>

          <button
            type="button"
            onClick={() => cargarDatos(pagina)}
            title="Recargar listado"
            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition-colors"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Listado de Solicitudes */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-slate-700 border-t-transparent"></div>
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-white py-12 text-center">
          <FileText size={28} className="mx-auto text-slate-300" />
          <p className="mt-2 text-xs font-medium text-slate-600">Sin registros</p>
          <p className="text-[11px] text-slate-400">No se encontraron solicitudes con los filtros aplicados.</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tickets.map((t) => (
            <div
              key={t.id}
              onClick={() => setTicketSeleccionado(t)}
              className="cursor-pointer rounded-lg border border-slate-200/90 bg-white p-4 shadow-2xs transition-all hover:border-slate-300 hover:shadow-xs flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <span className="font-mono text-xs font-medium tracking-tight text-slate-900">
                    {t.codigo}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {t.urgencia === "urgente" && (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 border border-rose-200">
                        Urgente
                      </span>
                    )}
                    <LinearStatusDot estado={t.estado} />
                  </div>
                </div>

                <div className="mt-3">
                  <p className="text-[13px] font-semibold text-slate-900 line-clamp-1">{t.nombre}</p>
                  <p className="text-[11px] font-mono text-slate-400">RUT: {t.rut}</p>
                  {(t.comite_nombre || t.vivienda_direccion) && (
                    <p className="mt-1 text-xs text-slate-600 line-clamp-1">
                      {t.comite_nombre ? `${t.comite_nombre} · ` : ""}
                      {t.vivienda_direccion || "Sin dirección"}
                    </p>
                  )}
                </div>

                <div className="mt-3 rounded border border-slate-100 bg-slate-50/70 p-2.5 text-xs">
                  {((t.recintos && t.recintos.length > 0) || t.recinto) && (
                    <div className="mb-1.5 flex flex-wrap gap-1">
                      {(t.recintos && t.recintos.length > 0
                        ? t.recintos
                        : t.recinto.split(",").map((s) => s.trim())
                      ).map((rec, i) => (
                        <span
                          key={i}
                          className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                        >
                          {rec}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="text-slate-700 line-clamp-2 text-[12px] leading-relaxed">{t.descripcion}</p>
                </div>

                {t.respuesta_tecnica && (
                  <div className="mt-2.5 rounded border border-emerald-200/70 bg-emerald-50/40 p-2 text-xs">
                    <p className="text-[10px] font-medium uppercase text-emerald-800">
                      Resolución Registrada:
                    </p>
                    <p className="text-slate-700 line-clamp-2 mt-0.5 text-[12px]">{t.respuesta_tecnica}</p>
                  </div>
                )}
              </div>

              <div className="mt-3.5 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="font-mono">{formatearFecha(t.creado_en)}</span>
                  {t.despachado_constructora ? (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 border border-emerald-200">
                      Despachado
                    </span>
                  ) : (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 border border-amber-200">
                      Por aprobar
                    </span>
                  )}
                </div>
                <span className="text-slate-700 font-medium hover:text-slate-950">
                  Gestionar →
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Paginación para volumen alto (200+ tickets) */}
      {!loading && totalTickets > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-2xs">
          <span>
            Mostrando <strong>{tickets.length}</strong> de <strong>{totalTickets}</strong> solicitud(es)
            {totalPaginas > 1 ? ` · Página ${pagina} de ${totalPaginas}` : ""}
          </span>
          {totalPaginas > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pagina <= 1}
                onClick={() => cambiarPagina(pagina - 1)}
                className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
              >
                ← Anterior
              </button>
              <button
                type="button"
                disabled={pagina >= totalPaginas}
                onClick={() => cambiarPagina(pagina + 1)}
                className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
              >
                Siguiente →
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal de Detalle */}
      {ticketSeleccionado && (
        <ModalGestionTicket
          ticket={ticketSeleccionado}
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

function ModalGestionTicket({ ticket, onClose, onGuardado, onEliminado }) {
  const [estado, setEstado] = useState(ticket.estado || "recibida");
  const [urgencia, setUrgencia] = useState(ticket.urgencia || "normal");
  const [respuesta, setRespuesta] = useState(ticket.respuesta_tecnica || "");
  const [tecnico, setTecnico] = useState(ticket.tecnico_responsable || "");
  const [guardando, setGuardando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [despachando, setDespachando] = useState(false);
  const [correoConstructora, setCorreoConstructora] = useState(
    ticket.correo_constructora_destino || ""
  );
  const [comentarioDespacho, setComentarioDespacho] = useState("");
  const [mensajeExito, setMensajeExito] = useState("");
  const [errorDespacho, setErrorDespacho] = useState("");

  const handleDespacharConstructora = async (forzar = false) => {
    setDespachando(true);
    setErrorDespacho("");
    setMensajeExito("");
    try {
      const res = await api.post(`/postventa/tickets/${ticket.id}/despachar_constructora/`, {
        destinatario: correoConstructora.trim(),
        comentario_ep: comentarioDespacho.trim(),
        forzar,
      });
      setEstado(res.data.estado);
      setMensajeExito(
        `Visto bueno registrado y enviado por correo a ${res.data.correo_constructora_destino || "la constructora"}.`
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
    ? `https://wa.me/${numeroLimpio.startsWith("56") ? numeroLimpio : "56" + numeroLimpio}?text=Estimado(a)%20${encodeURIComponent(
        ticket.nombre
      )},%20le%20escribimos%20desde%20la%20Entidad%20Patrocinante%20respecto%20a%20su%20solicitud%20${ticket.codigo}.`
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-xl rounded-lg bg-white p-5 shadow-xl my-6 max-h-[90vh] overflow-y-auto border border-slate-200">
        <div className="flex items-start justify-between border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold text-slate-900">
                {ticket.codigo}
              </span>
              <LinearStatusDot estado={estado} />
              {urgencia === "urgente" && (
                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 border border-rose-200">
                  Urgente
                </span>
              )}
            </div>
            <h2 className="mt-1 text-base font-semibold tracking-tight text-slate-900">{ticket.nombre}</h2>
            <p className="text-[11px] font-mono text-slate-400">RUT: {ticket.rut} · Ingresado el {formatearFecha(ticket.creado_en)}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 rounded border border-slate-200/80 bg-slate-50/50 p-3 text-xs">
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Ubicación</p>
            <p className="text-slate-800 font-medium mt-0.5">
              {ticket.comite_nombre ? `${ticket.comite_nombre} · ` : ""}
              {ticket.vivienda_direccion || "Sin dirección"}
            </p>
            {((ticket.recintos && ticket.recintos.length > 0) || ticket.recinto) && (
              <div className="mt-1 flex flex-wrap gap-1">
                {(ticket.recintos && ticket.recintos.length > 0
                  ? ticket.recintos
                  : ticket.recinto.split(",").map((s) => s.trim())
                ).map((rec, i) => (
                  <span
                    key={i}
                    className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                  >
                    {rec}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Contacto</p>
            <p className="text-slate-800 font-medium mt-0.5">{ticket.telefono || "Sin teléfono"}</p>
            {ticket.email && (
              <a
                href={`mailto:${ticket.email}`}
                className="text-[11px] text-slate-600 hover:text-slate-900 underline block mt-0.5"
              >
                {ticket.email}
              </a>
            )}
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-slate-950 underline"
              >
                Abrir conversación WhatsApp
              </a>
            )}
          </div>
        </div>

        {/* Detalle por Recintos (Observaciones y Fotos) */}
        {ticket.items && ticket.items.length > 0 ? (
          <div className="mt-3.5 space-y-2">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
              Recintos Reportados con Observaciones y Fotos ({ticket.items.length})
            </label>
            <div className="space-y-2.5">
              {ticket.items.map((it, idx) => (
                <div key={it.id || idx} className="rounded border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-800 text-[9px] font-semibold text-white">
                        {idx + 1}
                      </span>
                      {it.recinto}
                    </span>
                  </div>
                  <p className="text-slate-800 text-[12px] leading-relaxed">
                    {it.observaciones || "Sin observaciones específicas"}
                  </p>
                  {it.foto && (
                    <div className="pt-1">
                      <a
                        href={it.foto}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded border border-slate-200 bg-white p-1 hover:bg-slate-50 transition"
                      >
                        <img
                          src={it.foto}
                          alt={it.recinto}
                          className="h-16 w-16 object-cover rounded border border-slate-200 shrink-0 cursor-pointer"
                        />
                        <span className="text-[11px] font-medium text-slate-700 underline">
                          Ver fotografía en tamaño original ↗
                        </span>
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="mt-3.5">
              <label className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Descripción del Caso</label>
              <div className="mt-1 rounded border border-slate-200 bg-white p-3 text-xs text-slate-800 leading-relaxed">
                {ticket.descripcion}
              </div>
            </div>

            {ticket.foto && (
              <div className="mt-3.5">
                <label className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Fotografía Adjunta</label>
                <div className="mt-1 overflow-hidden rounded border border-slate-200 bg-slate-50 max-h-56 flex items-center justify-center">
                  <img
                    src={ticket.foto}
                    alt="Foto de la falla"
                    className="max-h-56 object-contain w-full cursor-pointer"
                    onClick={() => window.open(ticket.foto, "_blank")}
                  />
                </div>
              </div>
            )}
          </>
        )}

        {/* Visto Bueno Profesional y Despacho por Correo a Constructora */}
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Mail size={14} className="text-slate-700" />
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-700">
                Visto Bueno y Despacho a Constructora
              </p>
            </div>
            {ticket.despachado_constructora ? (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                Despachado
              </span>
            ) : (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                Pendiente de aprobación
              </span>
            )}
          </div>

          {ticket.despachado_constructora && (
            <p className="text-[11px] text-emerald-800 bg-emerald-50/70 border border-emerald-200/70 rounded px-2.5 py-1.5">
              Enviado el <strong>{formatearFecha(ticket.fecha_despacho_constructora)}</strong> a{" "}
              <span className="font-mono">{ticket.correo_constructora_destino || "constructora"}</span>
              {ticket.despachado_por ? ` por ${ticket.despachado_por}` : ""}.
            </p>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-medium text-slate-600">
                Correo Constructora (opcional, usa predeterminado si se deja vacío)
              </label>
              <input
                type="email"
                placeholder="Predeterminado del sistema"
                value={correoConstructora}
                onChange={(e) => setCorreoConstructora(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-800 focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-slate-600">
                Nota de Visto Bueno EP (opcional)
              </label>
              <input
                type="text"
                placeholder="Ej: Aprobado para reparación en garantía"
                value={comentarioDespacho}
                onChange={(e) => setComentarioDespacho(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-800 focus:outline-hidden"
              />
            </div>
          </div>

          {errorDespacho && (
            <div className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
              {errorDespacho}
            </div>
          )}

          <div className="flex justify-end">
            {!ticket.despachado_constructora ? (
              <button
                type="button"
                disabled={despachando}
                onClick={() => handleDespacharConstructora(false)}
                className="inline-flex items-center gap-1.5 rounded bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 transition-colors"
              >
                <Send size={12} />
                {despachando ? "Enviando correo..." : "Dar visto bueno y despachar a constructora"}
              </button>
            ) : (
              <button
                type="button"
                disabled={despachando}
                onClick={() => {
                  if (window.confirm("Este ticket ya fue enviado a la constructora. ¿Deseas reenviarlo por correo?")) {
                    handleDespacharConstructora(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors"
              >
                <Send size={12} />
                {despachando ? "Reenviando..." : "Reenviar correo a constructora"}
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleGuardar} className="mt-4 border-t border-slate-100 pt-3.5 space-y-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Resolución Técnica EP
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600">Estado</label>
              <select
                value={estado}
                onChange={(e) => setEstado(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-800 focus:outline-hidden"
              >
                <option value="recibida">Pendiente</option>
                <option value="en_gestion">En atención</option>
                <option value="resuelta">Finalizada</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600">Prioridad</label>
              <select
                value={urgencia}
                onChange={(e) => setUrgencia(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-800 focus:outline-hidden"
              >
                <option value="normal">Normal</option>
                <option value="urgente">Urgente</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600">
              Responsable o Cuadrilla
            </label>
            <input
              type="text"
              placeholder="Ej: Técnico EP / Constructora"
              value={tecnico}
              onChange={(e) => setTecnico(e.target.value)}
              className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-800 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600">
              Resolución Técnica (Visible al beneficiario)
            </label>
            <textarea
              rows={3}
              placeholder="Detalle de la solución o constatación técnica..."
              value={respuesta}
              onChange={(e) => setRespuesta(e.target.value)}
              className="mt-1 w-full rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-800 focus:border-slate-800 focus:outline-hidden placeholder-slate-400 leading-relaxed"
            />
          </div>

          {mensajeExito && (
            <div className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800">
              {mensajeExito}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={eliminando || guardando}
              onClick={handleEliminarTicket}
              className="inline-flex items-center gap-1.5 rounded border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 transition-colors"
            >
              <Trash2 size={13} />
              {eliminando ? "Eliminando..." : "Eliminar ticket"}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
              >
                Cerrar
              </button>
              <button
                type="submit"
                disabled={guardando || eliminando}
                className="rounded bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {guardando ? "Guardando..." : "Guardar Resolución"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function LinearStatusDot({ estado }) {
  if (estado === "resuelta") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium text-slate-700 border border-slate-200 bg-white">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Finalizada
      </span>
    );
  }
  if (estado === "en_gestion") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium text-slate-700 border border-slate-200 bg-white">
        <span className="h-1.5 w-1.5 rounded-full bg-blue-500" /> En atención
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium text-slate-700 border border-slate-200 bg-white">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Pendiente
    </span>
  );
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
