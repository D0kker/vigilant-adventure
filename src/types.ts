export type MonitorStatus = 'healthy' | 'degraded' | 'down' | 'unknown';
export type Environment = 'testing' | 'production';
export type MonitorType = 'dns' | 'datacenter';

export interface SiteConfig {
  id: string;
  name: string;
  url: string;
  expectedDnsTarget?: string;
  environment: Environment;
  monitorType: MonitorType;
}

export interface CloudTarget {
  provider: string;
  service: string;
  region: string;
  location: string;
  countryCode: string;
  countryName: string;
  target: string;
}

export interface SiteMonitor {
  id: string;
  name: string;
  url: string;
  status: MonitorStatus;
  statusCode?: number;
  latencyMs?: number;
  checkedAt?: string;
  error?: string;
  recordType?: string;
  dnsValues?: string[];
  cnameChain?: string[];
  dnsTarget?: string;
  dnsTargetSource?: 'observed' | 'configured';
  expectedDnsTarget?: string;
  targetVerification?: 'match' | 'mismatch' | 'unverified';
  cloud?: CloudTarget;
  dnsTargets?: DiscoveredDnsTarget[];
  dataCenterNodes?: DiscoveredDataCenterNode[];
  environment: Environment;
  monitorType: MonitorType;
  dataCenter?: DataCenterNode;
  dataCenters?: DataCenterNode[];
}

export interface DataCenterNode {
  code: 'BGDC' | 'BGCA';
  location: 'Clayton' | 'Divisa';
  countryCode: 'PA';
  countryName: 'Panamá';
  nodeId: string;
  nodeNumber: string;
}

export interface DiscoveredDnsTarget {
  target: string;
  firstSeen: string;
  lastSeen: string;
  active: boolean;
  source?: 'observed' | 'configured';
  recordType?: string;
  cloud?: CloudTarget;
}

export interface DiscoveredDataCenterNode extends DiscoveredDnsTarget {
  dataCenter?: DataCenterNode;
}

export interface TopologySnapshot {
  sourceId: string;
  domainName: string;
  recordsCount: number;
  checkedAt: string;
  sites: SiteMonitor[];
}
