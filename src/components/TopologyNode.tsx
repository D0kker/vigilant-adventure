import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Activity, Cloud, CloudCog, Globe2, Server } from 'lucide-react';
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

const icons = { internet: Globe2, zone: Cloud, site: Server, cloud: CloudCog };

export function TopologyNode({ data }: NodeProps) {
  const node = data as TopologyNodeData;
  const Icon = icons[node.kind];
  return (
    <div className={`topology-node topology-node--${node.kind} status-${node.status ?? 'healthy'}${node.historical ? ' is-historical' : ''}`} aria-disabled={node.historical || undefined}>
      {node.kind !== 'internet' && <Handle type="target" position={Position.Left} />}
      {node.kind !== 'cloud' && <div className="node-icon"><Icon size={17} /></div>}
      <div className="node-copy">
        {node.kind !== 'cloud' && <span className="node-kicker">{node.kind === 'zone' ? 'DNS ZONE' : node.kind === 'site' ? node.site?.recordType ?? 'ENDPOINT' : 'EDGE'}</span>}
        <strong>{node.label}</strong>
        {node.kind === 'cloud' ? <><span className="node-region">{node.region}</span><span className="node-location">{node.location}</span></> : <span className="node-subtitle">{node.subtitle}</span>}
      </div>
      {node.kind === 'cloud' && node.countryCode && node.countryName && (
        <div className="cloud-flag-badge">
          <CountryFlag className="country-flag" countryCode={node.countryCode} countryName={node.countryName} />
        </div>
      )}
      {node.kind === 'site' && <div className="node-metric"><Activity size={13} />{node.site?.latencyMs ?? '—'} ms</div>}
      {node.meta && node.kind !== 'cloud' && <span className="node-meta">{node.meta}</span>}
      {node.kind !== 'cloud' && <Handle type="source" position={Position.Right} />}
    </div>
  );
}
