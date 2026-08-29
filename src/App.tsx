import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Alert, AppBar, Avatar, Box, Button, Chip, CircularProgress, Container, IconButton,
  Paper, Skeleton, Stack, Tab, Tabs, Toolbar, Tooltip, Typography,
} from '@mui/material';
import AccountTreeOutlined from '@mui/icons-material/AccountTreeOutlined';
import CloudQueueOutlined from '@mui/icons-material/CloudQueueOutlined';
import DnsOutlined from '@mui/icons-material/DnsOutlined';
import NotificationsOutlined from '@mui/icons-material/NotificationsOutlined';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import ScienceOutlined from '@mui/icons-material/ScienceOutlined';
import SecurityOutlined from '@mui/icons-material/SecurityOutlined';
import SpeedOutlined from '@mui/icons-material/SpeedOutlined';
import StorageOutlined from '@mui/icons-material/StorageOutlined';
import { isDemoMode, streamSnapshot } from './lib/api';
import { demoSnapshot } from './lib/demo-data';
import { SiteTable } from './components/SiteTable';
import { Topology } from './components/Topology';
import { DnsRegistry } from './components/DnsRegistry';
import type { Environment, TopologySnapshot } from './types';

const POLL_MS = Number(import.meta.env.VITE_POLL_INTERVAL_MS) || 30_000;

function DashboardSkeleton() {
  return (
    <Stack spacing={2} aria-busy="true" aria-label="Cargando dashboard">
      <Box><Skeleton width={170} /><Skeleton width="42%" height={58} /></Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 2 }}>
        {[0, 1, 2].map((item) => <Skeleton key={item} variant="rounded" height={112} />)}
      </Box>
      <Skeleton variant="rounded" height={568} />
      <Skeleton variant="rounded" height={320} />
    </Stack>
  );
}

function StatCard({ icon, label, value, detail, tone = 'primary' }: {
  icon: ReactNode;
  label: string;
  value: string | number;
  detail: string;
  tone?: 'primary' | 'secondary' | 'warning';
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2.25, display: 'flex', alignItems: 'center', gap: 2, minHeight: 112 }}>
      <Avatar variant="rounded" sx={{ width: 48, height: 48, bgcolor: `${tone}.main`, color: `${tone}.contrastText` }}>{icon}</Avatar>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.1 }}>{label}</Typography>
        <Typography variant="h5" sx={{ mt: .5 }}>{value}</Typography>
      </Box>
      <Chip label={detail} color={tone} size="small" variant="outlined" sx={{ ml: 'auto' }} />
    </Paper>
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
    } catch (cause) {
      if ((cause as Error).name !== 'AbortError') setError((cause as Error).message);
    } finally {
      setLoading(false);
      hasLoadedRef.current = true;
      setHasLoaded(true);
    }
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
  const testingCount = snapshot.sites.filter((site) => site.environment === 'testing').length;
  const productionCount = snapshot.sites.filter((site) => site.environment === 'production').length;

  return (
    <Box sx={{ minHeight: '100vh' }}>
      <AppBar position="sticky" elevation={0}>
        <Toolbar sx={{ minHeight: { xs: 64, md: 72 }, gap: 2 }}>
          <Avatar variant="rounded" sx={{ bgcolor: 'primary.main', color: 'primary.contrastText' }}><AccountTreeOutlined /></Avatar>
          <Box sx={{ mr: { xs: 0, md: 3 }, display: { xs: 'none', sm: 'block' } }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 750, lineHeight: 1 }}>Vigilant</Typography>
            <Typography variant="caption" color="text.secondary">Network observability</Typography>
          </Box>
          <Tabs value={activeTab} onChange={(_, value) => setActiveTab(value)} aria-label="Secciones" sx={{ alignSelf: 'stretch', '& .MuiTab-root': { minHeight: '100%' } }}>
            <Tab value="overview" label="Dashboard" />
            <Tab value="registry" label="DNS registrados" />
          </Tabs>
          <Box sx={{ flexGrow: 1 }} />
          <Chip size="small" color={environment === 'testing' ? 'warning' : 'success'} variant="outlined" label={environment === 'testing' ? 'Pruebas' : 'Producción'} />
          <Tooltip title="Notificaciones"><IconButton aria-label="Notificaciones"><NotificationsOutlined /></IconButton></Tooltip>
          <Avatar sx={{ width: 34, height: 34, fontSize: 13 }}>VA</Avatar>
        </Toolbar>
      </AppBar>

      <Container maxWidth={false} sx={{ maxWidth: 1800, py: { xs: 3, md: 5 }, px: { xs: 2, md: 4 } }}>
        {activeTab === 'registry' ? (
          <DnsRegistry onSaved={async () => { await refresh(); setActiveTab('overview'); }} />
        ) : !hasLoaded ? <DashboardSkeleton /> : (
          <Stack spacing={2.5} role="tabpanel">
            <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', md: 'flex-end' }, gap: 2 }}>
              <Box>
                <Typography variant="overline" color="primary.main">Observabilidad / infraestructura</Typography>
                <Typography variant="h3" sx={{ fontSize: { xs: '2rem', md: '2.8rem' }, mt: .25 }}>Topología de servicios</Typography>
                <Typography color="text.secondary" sx={{ mt: .75 }}>Salud, rutas DNS y data centers detectados en tiempo real.</Typography>
              </Box>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                {isDemoMode && <Chip label="Demo data" color="warning" variant="outlined" />}
                <Button variant="contained" startIcon={loading ? <CircularProgress size={17} color="inherit" /> : <RefreshOutlined />} onClick={() => void refresh()} disabled={loading}>Actualizar</Button>
              </Stack>
            </Stack>

            {error && <Alert severity="error">No se pudo actualizar la información: {error}. Se muestra el último snapshot.</Alert>}

            <Paper variant="outlined">
              <Tabs value={environment} onChange={(_, value) => setEnvironment(value)} aria-label="Ambientes" variant="fullWidth">
                <Tab value="testing" icon={<ScienceOutlined />} iconPosition="start" label={`Pruebas · ${testingCount}`} />
                <Tab value="production" icon={<StorageOutlined />} iconPosition="start" label={`Producción · ${productionCount}`} />
              </Tabs>
            </Paper>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, gap: 2 }}>
              <StatCard icon={<SecurityOutlined />} label="Servicios saludables" value={`${healthy} / ${visibleSites.length}`} detail="Live" tone="secondary" />
              <StatCard icon={<SpeedOutlined />} label="Respuesta promedio" value={`${avgLatency} ms`} detail={avgLatency > 800 ? 'Lento' : 'Nominal'} tone={avgLatency > 800 ? 'warning' : 'primary'} />
              <StatCard icon={<CloudQueueOutlined />} label="Monitores" value={visibleSites.length} detail="Activos" />
            </Box>

            <Paper variant="outlined" sx={{ position: 'relative', overflow: 'hidden' }}>
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><DnsOutlined color="primary" /><Typography variant="subtitle2">Live topology</Typography></Stack>
                <Typography variant="caption" color="text.secondary">Actualizado {new Date(snapshot.checkedAt).toLocaleTimeString()}</Typography>
              </Stack>
              {visibleSites.length ? <Topology snapshot={visibleSnapshot} /> : <Box sx={{ minHeight: 240, display: 'grid', placeItems: 'center' }}><Typography color="text.secondary">No hay monitores registrados en este ambiente.</Typography></Box>}
              <Stack direction="row" spacing={2} sx={{ position: 'absolute', right: 16, bottom: 12, px: 1.5, py: .75, borderRadius: 2, bgcolor: 'rgba(11,17,27,.88)', border: 1, borderColor: 'divider' }}>
                {[['success.main', 'Healthy'], ['warning.main', 'Degraded'], ['error.main', 'Down']].map(([color, label]) => <Stack key={label} direction="row" spacing={.75} sx={{ alignItems: 'center' }}><Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color }} /><Typography variant="caption">{label}</Typography></Stack>)}
              </Stack>
            </Paper>

            <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
                <Typography variant="subtitle2">Servicios monitoreados</Typography>
                <Typography variant="caption" color="text.secondary">{snapshot.domainName}</Typography>
              </Stack>
              <SiteTable sites={visibleSites} />
            </Paper>
          </Stack>
        )}
      </Container>
    </Box>
  );
}
