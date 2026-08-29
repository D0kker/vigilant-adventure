import {
  Box, Chip, Link, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, Tooltip, Typography,
} from '@mui/material';
import OpenInNewOutlined from '@mui/icons-material/OpenInNewOutlined';
import type { MonitorStatus, SiteMonitor } from '../types';
import { CountryFlag } from './CountryFlag';

const statusColor: Record<MonitorStatus, 'success' | 'warning' | 'error' | 'default'> = {
  healthy: 'success', degraded: 'warning', down: 'error', unknown: 'default',
};

export function SiteTable({ sites }: { sites: SiteMonitor[] }) {
  return (
    <TableContainer>
      <Table sx={{ minWidth: 900 }}>
        <TableHead>
          <TableRow>
            <TableCell>Servicio</TableCell>
            <TableCell>Respuesta</TableCell>
            <TableCell>Destino DNS</TableCell>
            <TableCell>Infraestructura</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {sites.map((site) => {
            const activeDataCenters = site.dataCenterNodes?.filter((node) => node.active) ?? [];
            return (
              <TableRow key={site.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                <TableCell>
                  <Stack direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
                    <Tooltip title={site.status}><Box sx={{ width: 10, height: 10, mt: .75, borderRadius: '50%', bgcolor: `${statusColor[site.status]}.main` }} /></Tooltip>
                    <Box>
                      <Typography variant="subtitle2">{site.name}</Typography>
                      <Link href={site.url} target="_blank" rel="noreferrer" underline="hover" variant="caption" sx={{ display: 'inline-flex', alignItems: 'center', gap: .5, mt: .5 }}>{site.url}<OpenInNewOutlined sx={{ fontSize: 13 }} /></Link>
                    </Box>
                  </Stack>
                </TableCell>
                <TableCell>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Chip size="small" color={statusColor[site.status]} label={site.statusCode ?? '—'} variant="outlined" />
                    <Typography variant="body2" color="text.secondary">{site.latencyMs ?? '—'} ms</Typography>
                  </Stack>
                  {site.error && <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: .75 }}>{site.error}</Typography>}
                </TableCell>
                <TableCell>
                  {site.monitorType === 'datacenter' ? (
                    <><Typography variant="body2" sx={{ fontFamily: 'monospace' }}>JSESSIONID</Typography><Typography variant="caption" color="text.secondary">Cookie inspeccionada · valor oculto</Typography></>
                  ) : (
                    <Tooltip title={site.cnameChain?.join(' → ') ?? ''}>
                      <Box>
                        <Typography variant="body2" sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{site.dnsTarget ?? site.dnsValues?.[0] ?? 'No resuelto'}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {site.dnsTargetSource === 'configured' ? 'Alias configurado' : site.cnameChain?.length ? 'CNAME observado' : 'DNS observado'}
                          {site.targetVerification ? ` · ${site.targetVerification === 'match' ? 'IP coincide' : site.targetVerification}` : ''}
                        </Typography>
                      </Box>
                    </Tooltip>
                  )}
                </TableCell>
                <TableCell>
                  {site.monitorType === 'datacenter' ? activeDataCenters.length ? (
                    <Stack spacing={.5}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><CountryFlag className="table-country-flag" countryCode="PA" countryName="Panamá" /><Typography variant="subtitle2">{activeDataCenters.map((node) => node.target).join(', ')}</Typography></Stack>
                      <Typography variant="caption" color="text.secondary">{activeDataCenters.map((node) => `${node.dataCenter?.location ?? node.recordType} · nodo ${node.dataCenter?.nodeNumber ?? '?'}`).join(' · ')}</Typography>
                    </Stack>
                  ) : <Typography variant="body2" color="text.secondary">Data center no identificado</Typography> : site.cloud ? (
                    <Stack spacing={.5}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><CountryFlag className="table-country-flag" countryCode={site.cloud.countryCode} countryName={site.cloud.countryName} /><Typography variant="subtitle2">{site.cloud.service}</Typography></Stack>
                      <Typography variant="caption" color="text.secondary">{site.cloud.region} · {site.cloud.location}</Typography>
                    </Stack>
                  ) : <Typography variant="body2" color="text.secondary">No detectada</Typography>}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
