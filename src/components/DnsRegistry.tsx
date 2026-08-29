import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, CircularProgress, Dialog, DialogActions,
  DialogContent, DialogContentText, DialogTitle, IconButton, MenuItem, Paper,
  Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import SaveOutlined from '@mui/icons-material/SaveOutlined';
import SettingsEthernetOutlined from '@mui/icons-material/SettingsEthernetOutlined';
import { getSites, saveSites } from '../lib/api';
import type { SiteConfig } from '../types';

export function DnsRegistry() {
  const [sites, setSites] = useState<SiteConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState<number | null>(null);

  useEffect(() => {
    void getSites()
      .then((result) => {
        setSites(result.map((site) => ({
          ...site,
          environment: site.environment ?? (site.url.includes('bgx-digital.com') ? 'testing' : 'production'),
          monitorType: site.monitorType ?? 'dns',
        })));
        setError(undefined);
      })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false));
  }, []);

  const update = (index: number, field: keyof SiteConfig, value: string) => {
    setSites((current) => current.map((site, siteIndex) => siteIndex === index ? { ...site, [field]: value } : site));
    setMessage(undefined);
  };

  const add = () => {
    setSites((current) => [...current, { id: `dns-${Date.now()}`, name: '', url: '', environment: 'testing', monitorType: 'dns' }]);
    setMessage(undefined);
  };

  const remove = () => {
    if (pendingDelete === null) return;
    setSites((current) => current.filter((_, siteIndex) => siteIndex !== pendingDelete));
    setPendingDelete(null);
    setMessage(undefined);
  };

  const submit = async () => {
    setSaving(true);
    setError(undefined);
    try {
      setSites(await saveSites(sites));
      setMessage('Configuración guardada. El monitoreo se está actualizando en segundo plano.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const deletingSite = pendingDelete === null ? undefined : sites[pendingDelete];

  return (
    <Stack spacing={3} role="tabpanel">
      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', md: 'flex-end' }, gap: 2 }}>
        <Box>
          <Typography variant="overline" color="primary.main">Configuración / registro JSON</Typography>
          <Typography variant="h3" sx={{ fontSize: { xs: '2rem', md: '2.8rem' }, mt: .25 }}>Registro DNS</Typography>
          <Typography color="text.secondary" sx={{ mt: .75 }}>Administra los endpoints, ambientes y tipos de monitor.</Typography>
        </Box>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
          <Button variant="outlined" startIcon={<AddOutlined />} onClick={add}>Agregar DNS</Button>
          <Button variant="contained" startIcon={saving ? <CircularProgress size={17} color="inherit" aria-label="Guardando configuración" /> : <SaveOutlined />} onClick={() => void submit()} disabled={saving || loading}>{saving ? 'Guardando configuración…' : 'Guardar cambios'}</Button>
        </Stack>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}
      {message && <Alert severity="success">{message}</Alert>}

      <Paper variant="outlined" sx={{ p: { xs: 1.5, md: 2.5 } }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
          <SettingsEthernetOutlined color="primary" />
          <Typography variant="h6">Endpoints configurados</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto' }}>{sites.length} registros</Typography>
        </Stack>

        {loading ? (
          <Box sx={{ minHeight: 220, display: 'grid', placeItems: 'center' }}><CircularProgress aria-label="Cargando registro" /></Box>
        ) : sites.length === 0 ? (
          <Box sx={{ minHeight: 220, display: 'grid', placeItems: 'center' }}><Typography color="text.secondary">No hay DNS registrados.</Typography></Box>
        ) : (
          <Stack spacing={1.5}>
            {sites.map((site, index) => (
              <Card key={`${site.id}-${index}`} variant="outlined">
                <CardContent sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.1fr 1.2fr 1.4fr auto' }, gap: 2, alignItems: 'start', '&:last-child': { pb: 2 } }}>
                  <Stack spacing={1.5}>
                    <TextField label="Nombre" value={site.name} onChange={(event) => update(index, 'name', event.target.value)} placeholder="Authentication API" fullWidth />
                    <Stack direction="row" spacing={1}>
                      <TextField select label="Ambiente" value={site.environment} onChange={(event) => update(index, 'environment', event.target.value)} fullWidth>
                        <MenuItem value="testing">Pruebas</MenuItem><MenuItem value="production">Producción</MenuItem>
                      </TextField>
                      <TextField select label="Tipo" value={site.monitorType} onChange={(event) => update(index, 'monitorType', event.target.value)} fullWidth>
                        <MenuItem value="dns">DNS / cloud</MenuItem><MenuItem value="datacenter">Data center</MenuItem>
                      </TextField>
                    </Stack>
                  </Stack>
                  <TextField label="DNS / URL" value={site.url} onChange={(event) => update(index, 'url', event.target.value)} placeholder="api.example.com" fullWidth />
                  <TextField label="Target esperado (opcional)" value={site.expectedDnsTarget ?? ''} onChange={(event) => update(index, 'expectedDnsTarget', event.target.value)} placeholder="d-example.execute-api.us-east-2.amazonaws.com" fullWidth />
                  <Tooltip title="Eliminar"><IconButton color="error" onClick={() => setPendingDelete(index)} aria-label={`Eliminar ${site.name || site.id}`}><DeleteOutlined /></IconButton></Tooltip>
                </CardContent>
              </Card>
            ))}
          </Stack>
        )}
      </Paper>

      <Dialog open={pendingDelete !== null} onClose={() => setPendingDelete(null)}>
        <DialogTitle>Eliminar registro</DialogTitle>
        <DialogContent><DialogContentText>¿Eliminar {deletingSite?.name || deletingSite?.url || 'este DNS'}? El cambio se aplicará cuando guardes.</DialogContentText></DialogContent>
        <DialogActions><Button onClick={() => setPendingDelete(null)}>Cancelar</Button><Button color="error" variant="contained" onClick={remove}>Eliminar</Button></DialogActions>
      </Dialog>
    </Stack>
  );
}
