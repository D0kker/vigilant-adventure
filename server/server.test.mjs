import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createMonitoringService, createRequestHandler, detectCloudTarget, detectDataCenter, loadDiscoveryHistory, loadSites, mergeDiscoveryHistory, monitorStatusFor, normalizeSite, probeDataCenter, resolveDnsRoute, resolveDnsRoutes, saveSites, SiteValidationError, updateDiscoveryHistory, validateSites } from './server.mjs';
import { awsRegions } from './cloud-regions.mjs';

async function requestHandler(handler, { method = 'GET', url = '/', body } = {}) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
  request.method = method;
  request.url = url;
  const result = {};
  const chunks = [];
  const response = {
    destroyed: false,
    writeHead(statusCode, headers) {
      result.statusCode = statusCode;
      result.headers = headers;
    },
    write(responseBody = '') {
      chunks.push(String(responseBody));
      result.body = chunks.join('');
      return true;
    },
    end(responseBody = '') {
      chunks.push(String(responseBody));
      result.body = chunks.join('');
    },
  };
  await handler(request, response);
  return result;
}

describe('DNS and cloud target detection', () => {
  it('identifies an API Gateway endpoint in Ohio', () => {
    expect(detectCloudTarget('d-994eslc409.execute-api.us-east-2.amazonaws.com')).toEqual({
      provider: 'AWS', service: 'API Gateway', region: 'us-east-2',
      location: 'Ohio', countryCode: 'US', countryName: 'Estados Unidos', target: 'd-994eslc409.execute-api.us-east-2.amazonaws.com',
    });
  });

  it('follows a CNAME chain before resolving addresses', async () => {
    const resolveCname = vi.fn()
      .mockResolvedValueOnce(['alias.internal.example'])
      .mockResolvedValueOnce(['d-994eslc409.execute-api.us-east-2.amazonaws.com'])
      .mockRejectedValueOnce(new Error('ENODATA'));
    const lookup = vi.fn().mockResolvedValue([{ address: '3.145.1.2' }]);
    const result = await resolveDnsRoute('ba-alpha-api.bgx-digital.com', { resolveCname, lookup });
    expect(result.cnameChain).toEqual(['alias.internal.example', 'd-994eslc409.execute-api.us-east-2.amazonaws.com']);
    expect(result.dnsTarget).toBe('d-994eslc409.execute-api.us-east-2.amazonaws.com');
    expect(result.addresses).toEqual(['3.145.1.2']);
    expect(result.cloud).toMatchObject({ location: 'Ohio', countryCode: 'US', countryName: 'Estados Unidos' });
  });

  it('preserves multiple terminal aliases returned by DNS', async () => {
    const resolveCname = vi.fn(async (hostname) => {
      if (hostname === 'api.example.com') return ['one.example.net', 'two.example.net', 'one.example.net'];
      throw new Error('ENODATA');
    });
    const lookup = vi.fn(async (hostname) => [{ address: hostname === 'one.example.net' ? '192.0.2.1' : '192.0.2.2' }]);
    const result = await resolveDnsRoute('api.example.com', { resolveCname, lookup });
    expect(result.observedTargets).toEqual(['one.example.net', 'two.example.net']);
    expect(result.addresses).toEqual(['192.0.2.1', '192.0.2.2']);
  });

  it('unifies rotating targets observed over repeated DNS samples', async () => {
    const samples = [
      { cnameChain: ['one.example.net'], observedTargets: ['one.example.net'], dnsTarget: 'one.example.net', addresses: ['192.0.2.1'] },
      { cnameChain: ['two.example.net'], observedTargets: ['two.example.net'], dnsTarget: 'two.example.net', addresses: ['192.0.2.2'] },
      { cnameChain: ['one.example.net'], observedTargets: ['one.example.net'], dnsTarget: 'one.example.net', addresses: ['192.0.2.1'] },
    ];
    const resolver = vi.fn(async () => samples.shift());
    const result = await resolveDnsRoutes('api.example.com', undefined, 3, resolver, 0);
    expect(resolver).toHaveBeenCalledTimes(3);
    expect(result.observedTargets).toEqual(['one.example.net', 'two.example.net']);
    expect(result.addresses).toEqual(['192.0.2.1', '192.0.2.2']);
  });

  it('does not classify unrelated DNS targets as AWS', () => {
    expect(detectCloudTarget('example.com')).toBeUndefined();
  });

  it('identifies an AWS load balancer region', () => {
    expect(detectCloudTarget('internal-api.elb.us-east-2.amazonaws.com')).toMatchObject({
      provider: 'AWS', service: 'Elastic Load Balancing', region: 'us-east-2', location: 'Ohio', countryCode: 'US',
    });
  });

  it('identifies API Gateway in Canada with Canadian geography', () => {
    expect(detectCloudTarget('d-example.execute-api.ca-central-1.amazonaws.com')).toMatchObject({
      provider: 'AWS', service: 'API Gateway', region: 'ca-central-1', location: 'Montreal', countryCode: 'CA', countryName: 'Canadá',
    });
  });

  it('identifies API Gateway in Brazil with Brazilian geography', () => {
    expect(detectCloudTarget('d-example.execute-api.sa-east-1.amazonaws.com')).toMatchObject({
      provider: 'AWS', service: 'API Gateway', region: 'sa-east-1', location: 'São Paulo', countryCode: 'BR', countryName: 'Brasil',
    });
  });

  it('identifies an ELB in Frankfurt with German geography', () => {
    expect(detectCloudTarget('internal-api.elb.eu-central-1.amazonaws.com')).toMatchObject({
      provider: 'AWS', service: 'Elastic Load Balancing', region: 'eu-central-1', location: 'Frankfurt', countryCode: 'DE', countryName: 'Alemania',
    });
  });

  it('keeps valid ISO country codes across the AWS region catalog', () => {
    expect(Object.keys(awsRegions).length).toBeGreaterThanOrEqual(30);
    expect(Object.values(awsRegions).every(({ countryCode }) => /^[A-Z]{2}$/.test(countryCode))).toBe(true);
  });

  it('verifies a configured DNS alias by resolved address', async () => {
    const resolveCname = vi.fn().mockRejectedValue(new Error('ENODATA'));
    const lookup = vi.fn()
      .mockResolvedValueOnce([{ address: '3.145.1.2' }])
      .mockResolvedValueOnce([{ address: '3.145.1.2' }, { address: '3.145.1.3' }]);
    const expected = 'd-994eslc409.execute-api.us-east-2.amazonaws.com';
    const result = await resolveDnsRoute('ba-alpha-api.bgx-digital.com', { resolveCname, lookup }, expected);
    expect(result.dnsTarget).toBe(expected);
    expect(result.dnsTargetSource).toBe('configured');
    expect(result.targetVerification).toBe('match');
    expect(result.cloud?.region).toBe('us-east-2');
  });
});

describe('site configuration', () => {
  const validSite = {
    id: 'ba-alpha-api',
    name: 'BA Alpha API',
    url: 'ba-alpha-api.bgx-digital.com',
    expectedDnsTarget: 'd-994eslc409.execute-api.us-east-2.amazonaws.com.',
  };

  it('normalizes a valid site and defaults its protocol to HTTPS', () => {
    expect(normalizeSite(validSite, 0)).toEqual({
      ...validSite,
      url: 'https://ba-alpha-api.bgx-digital.com/',
      environment: 'testing',
      monitorType: 'dns',
      expectedDnsTarget: 'd-994eslc409.execute-api.us-east-2.amazonaws.com',
    });
  });

  it('classifies physical data centers without exposing the session id', () => {
    expect(detectDataCenter('bgdc01ABC-secret')).toMatchObject({ code: 'BGDC', location: 'Clayton', nodeId: 'BGDC01', nodeNumber: '01' });
    expect(detectDataCenter('bgca02XYZ-secret')).toMatchObject({ code: 'BGCA', location: 'Divisa', nodeId: 'BGCA02', nodeNumber: '02' });
    expect(detectDataCenter('opaque-session-id.bgdcbelapp01')).toMatchObject({ code: 'BGDC', location: 'Clayton', nodeId: 'BGDCBELAPP01', nodeNumber: '01' });
    expect(detectDataCenter('opaque-session-id.bgcaweb12')).toMatchObject({ code: 'BGCA', location: 'Divisa', nodeId: 'BGCAWEB12', nodeNumber: '12' });
    expect(detectDataCenter('another-prefix')).toBeUndefined();
  });

  it('retries the data center probe and combines distinct nodes without retaining cookie values', async () => {
    const cookies = ['opaque.bgdcbelapp01', 'opaque.bgdcbelapp02', 'opaque.bgdcbelapp01'];
    const fetchImpl = vi.fn(async () => new Response('', {
      status: 200,
      headers: { 'set-cookie': `JSESSIONID=${cookies.shift()}; Path=/; Secure` },
    }));
    const result = await probeDataCenter('https://example.com/', 3, fetchImpl, 0);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(result.dataCenters.map(({ nodeId }) => nodeId)).toEqual(['BGDCBELAPP01', 'BGDCBELAPP02']);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(result)).not.toContain('opaque');
  });

  it('treats 401 and 403 as reachable for DNS and data center monitors', () => {
    for (const status of [401, 403]) {
      const response = { ok: false, status };
      expect(monitorStatusFor('datacenter', response, 200)).toBe('healthy');
      expect(monitorStatusFor('datacenter', response, 1200)).toBe('degraded');
      expect(monitorStatusFor('dns', response, 200)).toBe('healthy');
      expect(monitorStatusFor('dns', response, 1200)).toBe('degraded');
    }
    expect(monitorStatusFor('datacenter', { ok: false, status: 500 }, 200)).toBe('down');
    expect(monitorStatusFor('dns', { ok: false, status: 404 }, 200)).toBe('down');
    expect(monitorStatusFor('dns', { ok: false, status: 500 }, 200)).toBe('down');
  });

  it.each([
    [{ name: 'Missing id', url: 'example.com' }, 'invalid id'],
    [{ id: 'Invalid ID', name: 'Bad id', url: 'example.com' }, 'invalid id'],
    [{ id: 'bad-url', name: 'Bad URL', url: 'ftp://example.com' }, 'HTTP(S)'],
    [{ id: 'bad-target', name: 'Bad target', url: 'example.com', expectedDnsTarget: 'not a hostname' }, 'expectedDnsTarget'],
    [{ id: 'extra', name: 'Extra', url: 'example.com', extra: true }, 'unknown fields'],
  ])('rejects invalid site configuration', (site, message) => {
    expect(() => normalizeSite(site, 0)).toThrow(message);
  });

  it('rejects duplicate ids', () => {
    expect(() => validateSites([validSite, { ...validSite, name: 'Duplicate' }])).toThrow('Duplicate site id');
  });

  it('persists and reloads a validated list', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'vigilant-sites-'));
    const path = join(directory, 'sites.json');
    try {
      const saved = await saveSites([validSite], path);
      expect(await loadSites(path)).toEqual(saved);
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(saved);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('does not replace the current file when validation fails', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'vigilant-sites-'));
    const path = join(directory, 'sites.json');
    try {
      await saveSites([validSite], path);
      await expect(saveSites([{ id: 'broken' }], path)).rejects.toBeInstanceOf(SiteValidationError);
      expect(await loadSites(path)).toHaveLength(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('lists and replaces sites through the HTTP API', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'vigilant-sites-'));
    const path = join(directory, 'sites.json');
    const monitoringService = {
      intervalMs: 30000,
      waitForSnapshot: vi.fn(),
      refreshAfterCurrent: vi.fn().mockResolvedValue(undefined),
    };
    const handler = createRequestHandler({ sitesConfigPath: path, monitoringService });
    try {
      await saveSites([validSite], path);
      const getResponse = await requestHandler(handler, { url: '/sites' });
      expect(getResponse.statusCode).toBe(200);
      expect(JSON.parse(getResponse.body).sites).toHaveLength(1);

      const replacement = { id: 'bel-stage-api', name: 'BEL Stage API', url: 'bel-stage-api.bgx-digital.com' };
      const putResponse = await requestHandler(handler, {
        method: 'PUT',
        url: '/sites',
        body: JSON.stringify({ sites: [replacement] }),
      });
      expect(putResponse.statusCode).toBe(200);
      expect(JSON.parse(putResponse.body).sites[0].id).toBe('bel-stage-api');
      expect((await loadSites(path))[0].id).toBe('bel-stage-api');
      expect(monitoringService.refreshAfterCurrent).toHaveBeenCalledOnce();

      const invalidResponse = await requestHandler(handler, {
        method: 'PUT',
        url: '/sites',
        body: JSON.stringify({ sites: [{ id: 'incomplete' }] }),
      });
      expect(invalidResponse.statusCode).toBe(400);
      expect(JSON.parse(invalidResponse.body)).toHaveProperty('error');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('server-owned monitoring cycle', () => {
  const snapshot = (checkedAt = '2026-08-29T12:00:00.000Z') => ({
    sourceId: 'container-local',
    domainName: 'example.com',
    recordsCount: 1,
    checkedAt,
    sites: [{
      id: 'api', name: 'API', url: 'https://api.example.com/', environment: 'production', monitorType: 'dns',
      status: 'healthy', checkedAt, dnsTarget: 'api.example.com', dnsValues: ['192.0.2.1'], dnsTargets: [],
    }],
  });

  it('starts one background collection and shares its result with all readers', async () => {
    let completeCollection;
    const collector = vi.fn(() => new Promise((resolve) => { completeCollection = resolve; }));
    const service = createMonitoringService({ collector, intervalMs: 60000, onError: vi.fn() });
    service.start();
    service.start();
    await Promise.resolve();

    const firstReader = service.waitForSnapshot();
    const secondReader = service.waitForSnapshot();
    expect(collector).toHaveBeenCalledOnce();

    completeCollection(snapshot());
    await expect(firstReader).resolves.toEqual(snapshot());
    await expect(secondReader).resolves.toEqual(snapshot());
    expect(service.getLatestSnapshot()).toEqual(snapshot());
    service.stop();
  });

  it('serves repeated JSON and NDJSON requests without launching new probes', async () => {
    const collector = vi.fn().mockResolvedValue(snapshot());
    const monitoringService = createMonitoringService({ collector, intervalMs: 60000 });
    await monitoringService.refresh();
    const handler = createRequestHandler({ monitoringService });

    const first = await requestHandler(handler, { url: '/status' });
    const second = await requestHandler(handler, { url: '/status' });
    const streamed = await requestHandler(handler, { url: '/status/stream' });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(JSON.parse(first.body)).toEqual(snapshot());
    expect(streamed.statusCode).toBe(200);
    expect(streamed.headers['content-type']).toContain('application/x-ndjson');
    expect(streamed.body.trim().split('\n').map((line) => JSON.parse(line).type)).toEqual(['start', 'site', 'complete']);
    expect(collector).toHaveBeenCalledOnce();
  });

  it('runs subsequent collections on the server interval without overlapping them', async () => {
    vi.useFakeTimers();
    const collector = vi.fn().mockResolvedValue(snapshot());
    const onError = vi.fn();
    const service = createMonitoringService({ collector, intervalMs: 5000, onError });
    try {
      service.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(collector).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(5000);
      expect(collector).toHaveBeenCalledTimes(2);
      expect(onError).not.toHaveBeenCalled();
    } finally {
      service.stop();
      vi.useRealTimers();
    }
  });

  it('keeps the last valid snapshot when a later collection fails', async () => {
    const collector = vi.fn()
      .mockResolvedValueOnce(snapshot())
      .mockRejectedValueOnce(new Error('temporary failure'));
    const service = createMonitoringService({ collector, intervalMs: 60000 });
    await service.refresh();
    await expect(service.refresh()).rejects.toThrow('temporary failure');
    await expect(service.waitForSnapshot()).resolves.toEqual(snapshot());
  });

  it('returns 503 while the server has no valid snapshot', async () => {
    const monitoringService = createMonitoringService({ collector: vi.fn(), intervalMs: 15000 });
    const handler = createRequestHandler({ monitoringService });
    const response = await requestHandler(handler, { url: '/status' });
    expect(response.statusCode).toBe(503);
    expect(response.headers['retry-after']).toBe('15');
    expect(JSON.parse(response.body).error).toContain('not available');
  });
});

describe('DNS discovery history', () => {
  const checkedSite = (overrides = {}) => ({
    id: 'api',
    name: 'API',
    url: 'https://api.example.com/',
    checkedAt: '2026-08-08T12:00:00.000Z',
    dnsTarget: 'old.elb.us-east-2.amazonaws.com',
    dnsTargetSource: 'observed',
    recordType: 'CNAME',
    cloud: {
      provider: 'AWS', service: 'Elastic Load Balancing', region: 'us-east-2',
      location: 'Ohio', countryCode: 'US', countryName: 'Estados Unidos',
      target: 'old.elb.us-east-2.amazonaws.com',
    },
    detectedDnsTargets: [{
      target: 'old.elb.us-east-2.amazonaws.com', source: 'observed',
      cloud: {
        provider: 'AWS', service: 'Elastic Load Balancing', region: 'us-east-2',
        location: 'Ohio', countryCode: 'US', countryName: 'Estados Unidos',
        target: 'old.elb.us-east-2.amazonaws.com',
      },
    }],
    ...overrides,
  });

  it('preserves old targets as inactive and snapshots their render metadata', () => {
    const first = mergeDiscoveryHistory({ version: 1, sites: {} }, [checkedSite()]);
    const second = mergeDiscoveryHistory(first, [checkedSite({
      checkedAt: '2026-08-09T12:00:00.000Z',
      dnsTarget: 'new.elb.ca-central-1.amazonaws.com',
      cloud: {
        provider: 'AWS', service: 'Elastic Load Balancing', region: 'ca-central-1',
        location: 'Montreal', countryCode: 'CA', countryName: 'Canadá',
        target: 'new.elb.ca-central-1.amazonaws.com',
      },
      detectedDnsTargets: [{
        target: 'new.elb.ca-central-1.amazonaws.com', source: 'observed',
        cloud: {
          provider: 'AWS', service: 'Elastic Load Balancing', region: 'ca-central-1',
          location: 'Montreal', countryCode: 'CA', countryName: 'Canadá',
          target: 'new.elb.ca-central-1.amazonaws.com',
        },
      }],
    })]);

    expect(second.sites.api.targets).toHaveLength(2);
    expect(second.sites.api.targets[0]).toMatchObject({
      target: 'old.elb.us-east-2.amazonaws.com', active: false,
      firstSeen: '2026-08-08T12:00:00.000Z', lastSeen: '2026-08-08T12:00:00.000Z',
      source: 'observed', recordType: 'CNAME',
      cloud: { region: 'us-east-2', countryCode: 'US' },
    });
    expect(second.sites.api.targets[1]).toMatchObject({
      target: 'new.elb.ca-central-1.amazonaws.com', active: true,
      cloud: { region: 'ca-central-1', countryCode: 'CA' },
    });
  });

  it('keeps firstSeen and refreshes lastSeen for an unchanged target', () => {
    const first = mergeDiscoveryHistory({ version: 1, sites: {} }, [checkedSite()]);
    const second = mergeDiscoveryHistory(first, [checkedSite({ checkedAt: '2026-08-10T12:00:00.000Z' })]);
    expect(second.sites.api.targets).toEqual([
      expect.objectContaining({
        active: true,
        firstSeen: '2026-08-08T12:00:00.000Z',
        lastSeen: '2026-08-10T12:00:00.000Z',
      }),
    ]);
  });

  it('keeps active destinations unchanged after a failed DNS discovery', () => {
    const first = mergeDiscoveryHistory({ version: 1, sites: {} }, [checkedSite()]);
    const failed = mergeDiscoveryHistory(first, [checkedSite({
      checkedAt: '2026-08-10T12:00:00.000Z',
      detectedDnsTargets: [],
    })]);
    expect(failed.sites.api.targets[0]).toMatchObject({
      target: 'old.elb.us-east-2.amazonaws.com', active: true,
      lastSeen: '2026-08-08T12:00:00.000Z',
    });
  });

  it('does not mix history when an id is reused for another hostname and prunes deleted ids', () => {
    const history = mergeDiscoveryHistory({ version: 1, sites: {} }, [
      checkedSite(),
      checkedSite({ id: 'deleted', url: 'https://deleted.example.com/', dnsTarget: 'deleted.example.net', detectedDnsTargets: [{ target: 'deleted.example.net', source: 'observed' }] }),
    ]);
    const next = mergeDiscoveryHistory(history, [checkedSite({
      url: 'https://replacement.example.com/', dnsTarget: 'replacement.example.net', cloud: undefined,
      detectedDnsTargets: [{ target: 'replacement.example.net', source: 'observed' }],
    })]);
    expect(Object.keys(next.sites)).toEqual(['api']);
    expect(next.sites.api.hostname).toBe('replacement.example.com');
    expect(next.sites.api.targets.map(({ target }) => target)).toEqual(['replacement.example.net']);
  });

  it('recovers from missing and corrupt files and persists updates atomically', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'vigilant-history-'));
    const path = join(directory, 'discovery-history.json');
    try {
      expect(await loadDiscoveryHistory(path)).toEqual({ version: 1, sites: {} });
      await writeFile(path, '{corrupt', 'utf8');
      expect(await loadDiscoveryHistory(path)).toEqual({ version: 1, sites: {} });

      const saved = await updateDiscoveryHistory([checkedSite()], path);
      expect(saved.sites.api.targets[0].active).toBe(true);
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(saved);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('serializes concurrent updates to the same history file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'vigilant-history-'));
    const path = join(directory, 'discovery-history.json');
    try {
      await Promise.all([
        updateDiscoveryHistory([checkedSite()], path),
        updateDiscoveryHistory([checkedSite({ checkedAt: '2026-08-09T12:00:00.000Z', dnsTarget: 'next.example.net', cloud: undefined, detectedDnsTargets: [{ target: 'next.example.net', source: 'observed' }] })], path),
      ]);
      const stored = await loadDiscoveryHistory(path);
      expect(stored.sites.api.targets).toHaveLength(2);
      expect(stored.sites.api.targets.at(-1)).toMatchObject({ target: 'next.example.net', active: true });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('keeps multiple simultaneously observed destinations active', () => {
    const site = checkedSite({
      detectedDnsTargets: [
        { target: 'one.example.net', source: 'observed' },
        { target: 'two.example.net', source: 'observed' },
      ],
    });
    const history = mergeDiscoveryHistory({ version: 1, sites: {} }, [site]);
    expect(history.sites.api.targets.map(({ target, active }) => ({ target, active }))).toEqual([
      { target: 'one.example.net', active: true },
      { target: 'two.example.net', active: true },
    ]);
  });

  it('persists data center nodes and enables only nodes found in the latest completed probe', () => {
    const dataCenterSite = (checkedAt, nodes) => checkedSite({
      monitorType: 'datacenter',
      checkedAt,
      deactivateMissingTargets: true,
      detectedDnsTargets: nodes.map((nodeNumber) => ({
        target: `BGDCBELAPP${nodeNumber}`,
        recordType: 'BGDC',
        dataCenter: {
          code: 'BGDC', location: 'Clayton', countryCode: 'PA', countryName: 'Panamá',
          nodeId: `BGDCBELAPP${nodeNumber}`, nodeNumber,
        },
      })),
    });
    const legacyHistory = {
      version: 1,
      sites: {
        api: {
          hostname: 'api.example.com',
          targets: [{
            target: 'tfzonasegura.bgeneral.com', firstSeen: '2026-08-07T12:00:00.000Z',
            lastSeen: '2026-08-07T12:00:00.000Z', active: true, recordType: 'CNAME',
          }],
        },
      },
    };
    const first = mergeDiscoveryHistory(legacyHistory, [dataCenterSite('2026-08-08T12:00:00.000Z', ['01', '02'])]);
    expect(first.sites.api.targets.some(({ target }) => target.startsWith('tf'))).toBe(false);
    const second = mergeDiscoveryHistory(first, [dataCenterSite('2026-08-09T12:00:00.000Z', ['02', '03'])]);
    expect(second.sites.api.targets.map(({ target, active }) => ({ target, active }))).toEqual([
      { target: 'BGDCBELAPP01', active: false },
      { target: 'BGDCBELAPP02', active: true },
      { target: 'BGDCBELAPP03', active: true },
    ]);
    expect(second.sites.api.targets[1].dataCenter).toMatchObject({ location: 'Clayton', nodeNumber: '02' });
  });
});
