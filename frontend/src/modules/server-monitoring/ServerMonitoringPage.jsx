import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, Cpu, HardDrive, MemoryStick, Network, RefreshCw, Server, Timer, Wifi } from 'lucide-react';
import './ServerMonitoringPage.css';

const formatBytes = (value) => {
  if (!Number.isFinite(value)) return 'No disponible';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value; let index = 0;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
};
const formatDuration = (seconds = 0) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [days ? `${days} d` : '', hours ? `${hours} h` : '', `${minutes} min`].filter(Boolean).join(' ');
};
const percent = (value) => Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;

function MetricCard({ title, value, detail, icon: Icon, progress, tone = 'primary' }) {
  return <div className="col-12 col-sm-6 col-xl-3"><section className="card h-100 border-0 shadow-sm server-metric-card"><div className="card-body p-3 p-lg-4"><div className="d-flex justify-content-between align-items-start gap-3"><div className="min-w-0"><div className="text-secondary small fw-semibold mb-2">{title}</div><div className="h3 fw-bold mb-1 text-truncate">{value}</div><div className="text-secondary small text-truncate">{detail}</div></div><span className={`server-metric-icon bg-${tone}-subtle text-${tone}`}><Icon size={20} /></span></div>{Number.isFinite(progress) && <div className="progress mt-3" role="progressbar" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100"><div className={`progress-bar bg-${tone}`} style={{ width: `${percent(progress)}%` }} /></div>}</div></section></div>;
}

function PhotobookStorageCard({ storage }) {
  const mounted = storage?.mounted === true;
  const available = storage?.available === true && Number.isFinite(storage?.percent);
  const usage = storage?.percent;
  const tone = !mounted ? 'danger' : !available ? 'secondary' : usage >= 90 ? 'danger' : usage >= 80 ? 'warning' : 'success';
  const status = !mounted ? 'Disco no montado' : !available ? 'Métricas no disponibles' : usage >= 90 ? 'Espacio crítico' : usage >= 80 ? 'Espacio bajo' : 'Operativo';
  return <div className="col-12"><section className="card border-0 shadow-sm server-photobook-storage-card"><div className="card-body p-3 p-lg-4">
    <div className="d-flex flex-column flex-md-row justify-content-between gap-3 mb-3">
      <div className="d-flex align-items-center gap-3"><span className="server-metric-icon bg-primary-subtle text-primary"><HardDrive size={20} /></span><div><h2 className="h6 fw-bold mb-1">Almacenamiento Photobook</h2><div className="small text-secondary">Disco dedicado para fotografías</div></div></div>
      <span className={`badge rounded-pill align-self-start text-bg-${tone}`}>{status}</span>
    </div>
    {available ? <>
      <div className="d-flex flex-wrap align-items-end justify-content-between gap-2 mb-2">
        <div><div className="h3 fw-bold mb-0">{usage.toFixed(1)}% <span className="fs-6 fw-normal text-secondary">utilizado</span></div><div className="small text-secondary">{formatBytes(storage.usedBytes)} usados de {formatBytes(storage.totalBytes)}</div></div>
        <div className="text-md-end"><div className="h5 fw-bold mb-0">{formatBytes(storage.freeBytes)}</div><div className="small text-secondary">disponibles</div></div>
      </div>
      <div className="progress server-storage-progress" role="progressbar" aria-label="Uso del almacenamiento Photobook" aria-valuenow={percent(usage)} aria-valuemin="0" aria-valuemax="100"><div className={`progress-bar bg-${tone}`} style={{ width: `${percent(usage)}%` }} /></div>
    </> : <div className={`alert alert-${mounted ? 'warning' : 'danger'} mb-0`}>{mounted ? 'El disco está montado, pero no se pudieron leer sus métricas.' : 'No se detectó el montaje del disco Photobook. Verifica el volumen y su montaje en el servidor.'}</div>}
    <div className="d-flex flex-wrap gap-2 justify-content-between small text-secondary mt-3"><span>Montaje: <code>{storage?.mountPoint || '/mnt/photobook-storage'}</code></span><span>{storage?.device || 'Dispositivo no detectado'}{storage?.filesystem ? ` · ${storage.filesystem}` : ''}</span></div>
  </div></section></div>;
}

export default function ServerMonitoringPage() {
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch('/api/server-monitor/metrics', { credentials: 'same-origin', cache: 'no-store' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'No fue posible obtener las métricas del servidor.');
      setMetrics(result); setError(''); setLastUpdated(new Date());
    } catch (cause) { setError(cause.message || 'No fue posible conectar con el monitor.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); const timer = window.setInterval(() => load(true), 15000); return () => window.clearInterval(timer); }, [load]);

  const host = metrics?.host;
  const containers = metrics?.docker?.containers || [];
  const running = containers.filter((item) => item.state === 'running').length;
  return <div className="container-fluid py-3 py-lg-4 server-monitoring-page">
    <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-4">
      <div><div className="text-uppercase text-secondary small fw-bold server-eyebrow">Infraestructura</div><h1 className="h3 fw-bold mb-1">Server Monitoring</h1><p className="text-secondary mb-0">Recursos y servicios del servidor de producción</p></div>
      <div className="d-flex align-items-center gap-2 flex-wrap"><span className="badge rounded-pill text-bg-success px-3 py-2"><span className="server-live-dot me-2" />{metrics ? 'Monitor conectado' : 'Conectando'}</span><button className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2" type="button" onClick={() => load()} disabled={loading}><RefreshCw size={15} className={loading ? 'server-spin' : ''} />Actualizar</button></div>
    </div>
    {error && <div className="alert alert-warning d-flex align-items-center gap-2" role="alert"><AlertTriangle size={18} /><span>{error}</span></div>}
    {loading && !metrics ? <div className="card border-0 shadow-sm"><div className="card-body p-5 text-center text-secondary"><div className="spinner-border spinner-border-sm me-2" role="status" />Obteniendo métricas del servidor…</div></div> : metrics && <>
      <div className="row g-3 mb-4">
        <MetricCard title="Procesador" value={host.cpuPercent == null ? 'Midiendo…' : `${host.cpuPercent.toFixed(1)}%`} detail={`${host.cpuCount} núcleos disponibles`} icon={Cpu} progress={host.cpuPercent} />
        <MetricCard title="Memoria RAM" value={`${host.memory.percent?.toFixed(1) ?? '—'}%`} detail={`${formatBytes(host.memory.usedBytes)} de ${formatBytes(host.memory.totalBytes)}`} icon={MemoryStick} progress={host.memory.percent} tone="info" />
        <MetricCard title="Almacenamiento" value={`${host.disk.percent?.toFixed(1) ?? '—'}%`} detail={`${formatBytes(host.disk.freeBytes)} disponibles`} icon={HardDrive} progress={host.disk.percent} tone="warning" />
        <MetricCard title="Tiempo activo" value={formatDuration(host.uptimeSeconds)} detail={host.hostname || 'Servidor'} icon={Timer} tone="success" />
      </div>
      <div className="row g-3 mb-4"><PhotobookStorageCard storage={host.photobookStorage} /></div>
      <div className="row g-3 mb-4">
        <div className="col-12 col-xl-4"><section className="card h-100 border-0 shadow-sm"><div className="card-body p-3 p-lg-4"><div className="d-flex align-items-center gap-2 mb-3"><Network size={18} className="text-primary" /><h2 className="h6 fw-bold mb-0">Tráfico de red</h2></div><div className="row g-3"><div className="col-6"><div className="text-secondary small mb-1">Entrada</div><div className="h5 fw-bold mb-0">{formatBytes(host.network?.rxBytesPerSecond)}/s</div></div><div className="col-6"><div className="text-secondary small mb-1">Salida</div><div className="h5 fw-bold mb-0">{formatBytes(host.network?.txBytesPerSecond)}/s</div></div></div><div className="small text-secondary mt-3">{host.platform} · {host.architecture}</div></div></section></div>
        <div className="col-12 col-xl-8"><section className="card h-100 border-0 shadow-sm"><div className="card-body p-3 p-lg-4"><div className="d-flex align-items-center justify-content-between gap-2 mb-3"><div className="d-flex align-items-center gap-2"><Server size={18} className="text-primary" /><h2 className="h6 fw-bold mb-0">Contenedores Docker</h2></div><span className="badge text-bg-light border">{running} / {containers.length} activos</span></div>{!metrics.docker.available && <div className="alert alert-warning mb-0">No se pudo consultar Docker. Las métricas del host siguen disponibles.</div>}{metrics.docker.available && <div className="table-responsive"><table className="table table-hover align-middle mb-0 server-containers-table"><thead><tr><th>Servicio</th><th>Estado</th><th className="text-end">CPU</th><th className="text-end">RAM</th></tr></thead><tbody>{containers.map((container) => <tr key={container.id}><td><div className="fw-semibold text-truncate server-container-name">{container.name || container.id}</div><div className="small text-secondary text-truncate server-container-image">{container.image}</div></td><td><span className={`badge rounded-pill ${container.state === 'running' ? 'text-bg-success' : 'text-bg-secondary'}`}>{container.state === 'running' ? 'En ejecución' : container.state}</span></td><td className="text-end text-nowrap">{container.cpuPercent == null ? '—' : `${container.cpuPercent.toFixed(1)}%`}</td><td className="text-end text-nowrap">{container.memory ? formatBytes(container.memory.usedBytes) : '—'}</td></tr>)}</tbody></table></div>}</div></section></div>
      </div>
      <div className="d-flex flex-wrap justify-content-between gap-2 text-secondary small"><span><Activity size={14} className="me-1" />Actualización automática cada 15 segundos</span><span><Wifi size={14} className="me-1" />Última actualización: {lastUpdated?.toLocaleTimeString('es-GT') || '—'}</span></div>
    </>}
  </div>;
}
