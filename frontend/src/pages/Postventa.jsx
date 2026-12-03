import { useEffect, useState } from "react";
import {
  ExternalLink,
  FileText,
  Mail,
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
            className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            {copiado ? "Enlace copiado" : "Copiar enlace"}
          </button>
          <a
            href="/postventa/solicitud"
            target="_blank"
            rel="noreferrer"
            className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 rounded bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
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

  const cambiarPagina = (nuevaPagina) => {
    if (nuevaPagina < 1 || nuevaPagina > totalPaginas) return;
    setPagina(nuevaPagina);
    cargarDatos(nuevaPagina);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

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

      {/* Búsqueda y Filtros optimizados para móvil */}
      <div className="rounded border border-slate-200 bg-white p-3 space-y-2.5">
        <form onSubmit={handleBuscar} className="flex gap-2">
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
              className="min-h-[42px] sm:min-h-[36px] w-full rounded border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] sm:min-h-[36px] rounded bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
          >
            Buscar
          </button>
          <button
            type="button"
            onClick={() => cargarDatos(pagina)}
            title="Recargar listado"
            className="min-h-[42px] sm:min-h-[36px] inline-flex items-center justify-center rounded border border-slate-300 bg-white px-2.5 text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
        </form>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <select
            value={filtroDespacho}
            onChange={(e) => setFiltroDespacho(e.target.value)}
            className="min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Todos los envíos ({metricas.total || 0})</option>
            <option value="0">Por aprobar ({metricas.pendientes_despacho ?? 0})</option>
            <option value="1">Despachados ({metricas.despachados ?? 0})</option>
          </select>

          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            className="min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Todos los estados</option>
            <option value="recibida">Pendientes</option>
            <option value="en_gestion">En atención</option>
            <option value="resuelta">Finalizadas</option>
          </select>

          <select
            value={filtroUrgencia}
            onChange={(e) => setFiltroUrgencia(e.target.value)}
            className="min-h-[42px] sm:min-h-[34px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Todas las prioridades</option>
            <option value="urgente">Solo urgentes</option>
            <option value="normal">Normal</option>
          </select>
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
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                className="min-h-[40px] sm:min-h-0 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={pagina >= totalPaginas}
                onClick={() => cambiarPagina(pagina + 1)}
                className="min-h-[40px] sm:min-h-0 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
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
      const res = await api.post(
        `/postventa/tickets/${ticket.id}/despachar_constructora/`,
        {
          destinatario: correoConstructora.trim(),
          comentario_ep: comentarioDespacho.trim(),
          forzar,
        }
      );
      setEstado(res.data.estado);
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4 overflow-y-auto">
      <div className="relative w-full max-w-xl rounded-t-lg sm:rounded-lg bg-white p-4 sm:p-5 shadow-xl max-h-[94vh] sm:max-h-[90vh] overflow-y-auto border border-slate-200">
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
            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        {/* Antecedentes y Contacto */}
        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 rounded border border-slate-200 bg-slate-50/70 p-3 text-xs">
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

        {/* Recintos y Fotografías */}
        {ticket.items && ticket.items.length > 0 ? (
          <div className="mt-3.5 space-y-2">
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
                      className="inline-flex items-center gap-2.5 rounded border border-slate-200 bg-white p-1.5 hover:bg-slate-50"
                    >
                      <img
                        src={it.foto}
                        alt={it.recinto}
                        className="h-16 w-16 object-cover rounded shrink-0"
                      />
                      <span className="text-xs font-medium text-slate-700 inline-flex items-center gap-1">
                        Ver fotografía <ExternalLink size={12} className="text-slate-400" />
                      </span>
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-3.5 space-y-2.5">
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
                    className="max-h-56 object-contain w-full"
                  />
                </a>
              </div>
            )}
          </div>
        )}

        {/* Visto Bueno Profesional y Despacho a Constructora */}
        <div className="mt-4 rounded border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Mail size={14} className="text-slate-700" />
              <p className="text-xs font-semibold text-slate-800">
                Visto bueno y despacho a constructora
              </p>
            </div>
            {ticket.despachado_constructora ? (
              <span className="text-xs font-semibold text-emerald-700">
                Despachado
              </span>
            ) : (
              <span className="text-xs font-semibold text-amber-700">
                Pendiente de aprobación
              </span>
            )}
          </div>

          {ticket.despachado_constructora && (
            <p className="border-l-2 border-emerald-600 bg-white px-2.5 py-1.5 text-xs text-slate-700">
              Enviado el <strong>{formatearFecha(ticket.fecha_despacho_constructora)}</strong> a{" "}
              <span className="font-mono">
                {ticket.correo_constructora_destino || "constructora"}
              </span>
              {ticket.despachado_por ? ` por ${ticket.despachado_por}` : ""}.
            </p>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Correo constructora (opcional)
              </label>
              <input
                type="email"
                inputMode="email"
                placeholder="Predeterminado del sistema"
                value={correoConstructora}
                onChange={(e) => setCorreoConstructora(e.target.value)}
                className="mt-1 min-h-[42px] sm:min-h-[36px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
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
                className="mt-1 min-h-[42px] sm:min-h-[36px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          {errorDespacho && (
            <div className="rounded border border-rose-300 bg-rose-50 px-2.5 py-2 text-xs text-rose-700">
              {errorDespacho}
            </div>
          )}

          <div className="flex justify-end">
            {!ticket.despachado_constructora ? (
              <button
                type="button"
                disabled={despachando}
                onClick={() => handleDespacharConstructora(false)}
                className="min-h-[44px] sm:min-h-[36px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 transition-colors"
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
                className="min-h-[44px] sm:min-h-[36px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors"
              >
                <Send size={13} />
                <span>
                  {despachando ? "Reenviando..." : "Reenviar correo a constructora"}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Resolución Técnica */}
        <form onSubmit={handleGuardar} className="mt-4 border-t border-slate-200 pt-3.5 space-y-3">
          <p className="text-xs font-semibold text-slate-800">
            Resolución técnica
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600">Estado</label>
              <select
                value={estado}
                onChange={(e) => setEstado(e.target.value)}
                className="mt-1 min-h-[42px] sm:min-h-[36px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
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
                className="mt-1 min-h-[42px] sm:min-h-[36px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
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
              className="mt-1 min-h-[42px] sm:min-h-[36px] w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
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

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={eliminando || guardando}
              onClick={handleEliminarTicket}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded border border-rose-200 bg-white px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 transition-colors"
            >
              <Trash2 size={13} />
              <span>{eliminando ? "Eliminando..." : "Eliminar ticket"}</span>
            </button>

            <div className="grid grid-cols-2 sm:flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] sm:min-h-[36px] rounded border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Cerrar
              </button>
              <button
                type="submit"
                disabled={guardando || eliminando}
                className="min-h-[44px] sm:min-h-[36px] rounded bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {guardando ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        </form>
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
