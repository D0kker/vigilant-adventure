import { ArrowUpRight } from 'lucide-react';
import type { SiteMonitor } from '../types';
import { CountryFlag } from './CountryFlag';

export function SiteTable({ sites }: { sites: SiteMonitor[] }) {
  return (
    <div className="site-table">
      <div className="table-head"><span>Service</span><span>Response</span><span>DNS target</span><span>Infrastructure</span></div>
      {sites.map((site) => (
          <div className="table-row" key={site.id}>
            <div className="service-cell"><span className={`tiny-status status-${site.status}`} /><div><strong>{site.name}</strong><a href={site.url} target="_blank" rel="noreferrer">{site.url}<ArrowUpRight size={12} /></a></div></div>
            <div><strong>{site.statusCode ?? '—'}</strong><span className="muted"> · {site.latencyMs ?? '—'} ms</span></div>
            <div className="dns-cell">{site.monitorType === 'datacenter' ? <><code>JSESSIONID</code><span>COOKIE INSPECTION · VALUE HIDDEN</span></> : <><code title={site.cnameChain?.join(' → ')}>{site.dnsTarget ?? site.dnsValues?.[0] ?? 'not resolved'}</code><span>{site.dnsTargetSource === 'configured' ? 'CONFIGURED ALIAS' : site.cnameChain?.length ? 'OBSERVED CNAME' : 'OBSERVED DNS'}{site.targetVerification ? ` · ${site.targetVerification === 'match' ? 'IP MATCH' : site.targetVerification.toUpperCase()}` : ''}</span></>}</div>
            <div className="cloud-cell">{site.monitorType === 'datacenter' ? site.dataCenterNodes?.some((node) => node.active) ? <><strong><CountryFlag className="country-flag" countryCode="PA" countryName="Panamá" />{site.dataCenterNodes.filter((node) => node.active).map((node) => node.target).join(', ')}</strong><span>{site.dataCenterNodes.filter((node) => node.active).map((node) => `${node.dataCenter?.location ?? node.recordType} · NODO ${node.dataCenter?.nodeNumber ?? '?'}`).join(' · ')}</span></> : <span className="muted">Data center no identificado</span> : site.cloud ? <><strong><CountryFlag className="country-flag" countryCode={site.cloud.countryCode} countryName={site.cloud.countryName} />{site.cloud.service}</strong><span className="cloud-region">{site.cloud.region}</span><span className="cloud-location">{site.cloud.location}</span></> : <span className="muted">No detectada</span>}</div>
          </div>
      ))}
    </div>
  );
}
