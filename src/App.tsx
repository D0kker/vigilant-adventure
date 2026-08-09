import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Bell, Building2, CloudCog, FlaskConical, RefreshCw, ShieldCheck, Waves } from 'lucide-react';
import { isDemoMode, streamSnapshot } from './lib/api';
import { demoSnapshot } from './lib/demo-data';
import { SiteTable } from './components/SiteTable';
import { Topology } from './components/Topology';
import { DnsRegistry } from './components/DnsRegistry';
import type { Environment, TopologySnapshot } from './types';

const POLL_MS = Number(import.meta.env.VITE_POLL_INTERVAL_MS) || 30_000;

function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton" aria-busy="true" aria-label="Cargando dashboard">
      <div className="skeleton-title"><i /><i /></div>
      <div className="skeleton-stats">{[0, 1, 2].map((item) => <i key={item} />)}</div>
      <div className="skeleton-panel"><i className="skeleton-heading" /><i className="skeleton-map" /></div>
      <div className="skeleton-panel skeleton-table">{[0, 1, 2, 3].map((item) => <i key={item} />)}</div>
    </div>
  );
}

export default function App() {
  const [snapshot, setSnapshot] = useState<TopologySnapshot>(demoSnapshot);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(isDemoMode);
  const hasLoadedRef = useRef(isDemoMode);
  const [error, setError] = useState<string>();
  const [activeTab, setActiveTab] = useState<'overview' | 'registry'>('overview');
  const [environment, setEnvironment] = useState<Environment>('testing');

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    const wasLoaded = hasLoadedRef.current;
    try {
      const complete = await streamSnapshot((base, site) => {
        setSnapshot((previous) => {
          const previousSites = wasLoaded ? previous.sites : [];
          const index = previousSites.findIndex((entry) => entry.id === site.id);
          const sites = index < 0 ? [...previousSites, site] : previousSites.map((entry, current) => current === index ? site : entry);
          return { ...base, sites };
        });
        hasLoadedRef.current = true;
        setHasLoaded(true);
      }, signal);
      setSnapshot(complete);
      setError(undefined);
    }
    catch (cause) { if ((cause as Error).name !== 'AbortError') setError((cause as Error).message); }
    finally { setLoading(false); hasLoadedRef.current = true; setHasLoaded(true); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [refresh]);

  const visibleSites = snapshot.sites.filter((site) => site.environment === environment);
  const visibleSnapshot = { ...snapshot, recordsCount: visibleSites.length, sites: visibleSites };
  const healthy = visibleSites.filter((site) => site.status === 'healthy').length;
  const avgLatency = Math.round(visibleSites.reduce((sum, site) => sum + (site.latencyMs ?? 0), 0) / Math.max(visibleSites.length, 1));

  return (
    <div className="app-shell">
      <header>
        <div className="brand"><span className="brand-mark"><Waves size={22} /></span><div><strong>VIGILANT</strong><small>NETWORK OBSERVABILITY</small></div></div>
        <nav role="tablist" aria-label="Secciones"><button role="tab" aria-selected={activeTab === 'overview'} className={activeTab === 'overview' ? 'nav-active' : ''} onClick={() => setActiveTab('overview')}>Dashboard</button><button role="tab" aria-selected={activeTab === 'registry'} className={activeTab === 'registry' ? 'nav-active' : ''} onClick={() => setActiveTab('registry')}>DNS registrados</button></nav>
        <div className="header-actions"><span className={`environment environment-${environment}`}><i />{environment === 'testing' ? 'pruebas' : 'producción'}</span><button className="icon-button" aria-label="Notificaciones"><Bell size={17} /></button><span className="avatar">VA</span></div>
      </header>

      <main>
        {activeTab === 'registry' ? <div role="tabpanel"><DnsRegistry onSaved={async () => { await refresh(); setActiveTab('overview'); }} /></div> : !hasLoaded ? <DashboardSkeleton /> : <div role="tabpanel">
        <section className="title-row">
          <div><span className="eyebrow">OBSERVABILIDAD / INFRAESTRUCTURA</span><h1>Topología de servicios</h1><p>Salud, rutas DNS y data centers detectados en tiempo real.</p></div>
          <div className="title-actions">{isDemoMode && <span className="demo-pill">DEMO DATA</span>}<button className="refresh-button" onClick={() => void refresh()} disabled={loading}><RefreshCw className={loading ? 'spin' : ''} size={16} />Refresh</button></div>
        </section>

        {error && <div className="error-banner">Could not refresh live data: {error}. Showing the last snapshot.</div>}

        <div className="environment-tabs" role="tablist" aria-label="Ambientes">
          <button role="tab" aria-selected={environment === 'testing'} onClick={() => setEnvironment('testing')}><FlaskConical size={18} /><span>Pruebas<small>bgx-digital.com</small></span><strong>{snapshot.sites.filter((site) => site.environment === 'testing').length}</strong></button>
          <button role="tab" aria-selected={environment === 'production'} onClick={() => setEnvironment('production')}><Building2 size={18} /><span>Producción<small>bgeneral.cloud y data centers</small></span><strong>{snapshot.sites.filter((site) => site.environment === 'production').length}</strong></button>
        </div>

        <section className="stats-grid">
          <article><span className="stat-icon green"><ShieldCheck /></span><div><small>SERVICIOS SALUDABLES</small><strong>{healthy}<em>/ {visibleSites.length}</em></strong></div><span className="trend">LIVE</span></article>
          <article><span className="stat-icon blue"><Activity /></span><div><small>AVG. RESPONSE</small><strong>{avgLatency}<em> ms</em></strong></div><span className={avgLatency > 800 ? 'trend warn' : 'trend'}>{avgLatency > 800 ? 'SLOW' : 'NOMINAL'}</span></article>
          <article><span className="stat-icon amber"><CloudCog /></span><div><small>MONITORES</small><strong>{visibleSites.length}</strong></div><span className="trend neutral">ACTIVOS</span></article>
        </section>

        <section className="panel topology-panel">
          <div className="panel-heading"><div><span className="live-dot" />LIVE TOPOLOGY</div><span>Updated {new Date(snapshot.checkedAt).toLocaleTimeString()}</span></div>
          {visibleSites.length ? <Topology snapshot={visibleSnapshot} /> : <div className="empty-environment">No hay monitores registrados en este ambiente.</div>}
          <div className="legend"><span><i className="healthy" />Healthy</span><span><i className="degraded" />Degraded</span><span><i className="down" />Down</span></div>
        </section>

        <section className="panel services-panel">
          <div className="panel-heading"><div>MONITORED SERVICES</div><span>{snapshot.domainName}</span></div>
          <SiteTable sites={visibleSites} />
        </section>
        </div>}
      </main>
    </div>
  );
}
