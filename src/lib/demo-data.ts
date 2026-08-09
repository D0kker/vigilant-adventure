import type { TopologySnapshot } from '../types';

export const demoSnapshot: TopologySnapshot = {
  sourceId: 'container-local',
  domainName: 'bgx-digital.com',
  recordsCount: 2,
  checkedAt: new Date().toISOString(),
  sites: [
    { id: 'ba-alpha-api', name: 'BA Alpha API', url: 'https://ba-alpha-api.bgx-digital.com', environment: 'testing', monitorType: 'dns', status: 'healthy', statusCode: 200, latencyMs: 184, recordType: 'A ALIAS', dnsValues: ['18.226.254.91'], dnsTarget: 'd-994eslc409.execute-api.us-east-2.amazonaws.com', dnsTargetSource: 'configured', expectedDnsTarget: 'd-994eslc409.execute-api.us-east-2.amazonaws.com', targetVerification: 'match', cloud: { provider: 'AWS', service: 'API Gateway', region: 'us-east-2', location: 'Ohio', countryCode: 'US', countryName: 'Estados Unidos', target: 'd-994eslc409.execute-api.us-east-2.amazonaws.com' } },
    { id: 'bel-stage-api', name: 'BEL Stage API', url: 'https://bel-stage-api.bgx-digital.com', environment: 'testing', monitorType: 'dns', status: 'degraded', statusCode: 200, latencyMs: 1240, recordType: 'A', dnsValues: ['35.173.68.164'], dnsTarget: 'bel-stage-api.bgx-digital.com', dnsTargetSource: 'observed' },
  ],
};
