import { Box, Chip, Paper, Stack, Typography } from '@mui/material';
import CloudOutlined from '@mui/icons-material/CloudOutlined';
import CloudQueueOutlined from '@mui/icons-material/CloudQueueOutlined';
import DnsOutlined from '@mui/icons-material/DnsOutlined';
import PublicOutlined from '@mui/icons-material/PublicOutlined';
import SpeedOutlined from '@mui/icons-material/SpeedOutlined';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { MonitorStatus, SiteMonitor } from '../types';
import { CountryFlag } from './CountryFlag';

export type TopologyNodeData = {
  kind: 'internet' | 'zone' | 'site' | 'cloud';
  label: string;
  subtitle: string;
  status?: MonitorStatus;
  site?: SiteMonitor;
  meta?: string;
  countryCode?: string;
  countryName?: string;
  region?: string;
  location?: string;
  historical?: boolean;
};

const icons = { internet: PublicOutlined, zone: CloudOutlined, site: DnsOutlined, cloud: CloudQueueOutlined };
const statusColor: Record<MonitorStatus, 'success' | 'warning' | 'error' | 'default'> = {
  healthy: 'success', degraded: 'warning', down: 'error', unknown: 'default',
};

export function TopologyNode({ data }: NodeProps) {
  const node = data as TopologyNodeData;
  const Icon = icons[node.kind];
  const color = statusColor[node.status ?? 'healthy'];
  return (
    <Paper
      elevation={node.historical ? 0 : 5}
      className={`topology-node topology-node--${node.kind}${node.historical ? ' is-historical' : ''}`}
      aria-disabled={node.historical || undefined}
      sx={{
        position: 'relative', p: 1.5, display: 'flex', alignItems: 'flex-start', gap: 1.25,
        border: 1, borderColor: node.historical ? 'text.disabled' : `${color}.main`,
        bgcolor: node.kind === 'cloud' ? 'rgba(19,36,50,.96)' : 'background.paper',
      }}
    >
      {node.kind !== 'internet' && <Handle type="target" position={Position.Left} />}
      {node.kind !== 'cloud' && <Box sx={{ width: 36, height: 36, flex: '0 0 36px', display: 'grid', placeItems: 'center', borderRadius: 2, bgcolor: `${color}.main`, color: `${color}.contrastText` }}><Icon fontSize="small" /></Box>}
      <Box sx={{ minWidth: 0, width: '100%' }}>
        {node.kind !== 'cloud' && <Typography variant="overline" color="text.secondary" sx={{ display: 'block', fontSize: 9, lineHeight: 1.2 }}>{node.kind === 'zone' ? 'DNS zone' : node.kind === 'site' ? node.site?.recordType ?? 'Endpoint' : 'Edge'}</Typography>}
        <Typography variant="subtitle2" noWrap title={node.label}>{node.label}</Typography>
        {node.kind === 'cloud' ? (
          <Stack spacing={.25} sx={{ mt: .5 }}><Typography variant="caption" color="primary.main">{node.region}</Typography><Typography variant="caption" color="text.secondary">{node.location}</Typography></Stack>
        ) : <Typography variant="caption" color="text.secondary" noWrap title={node.subtitle}>{node.subtitle}</Typography>}
      </Box>
      {node.kind === 'cloud' && node.countryCode && node.countryName && <Box className="cloud-flag-badge"><CountryFlag className="topology-country-flag" countryCode={node.countryCode} countryName={node.countryName} /></Box>}
      {node.kind === 'site' && <Chip className="node-latency" size="small" variant="outlined" icon={<SpeedOutlined />} label={`${node.site?.latencyMs ?? '—'} ms`} color={color} />}
      {node.meta && node.kind !== 'cloud' && <Typography className="node-meta" variant="caption" color="text.secondary">{node.meta}</Typography>}
      {node.kind !== 'cloud' && <Handle type="source" position={Position.Right} />}
    </Paper>
  );
}
