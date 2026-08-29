import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { lookup, resolveCname, resolveNs, Resolver } from 'node:dns/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { awsRegions, unknownRegion } from './cloud-regions.mjs';

const port = Number(process.env.PORT ?? 8080);
const configPath = process.env.SITES_CONFIG_PATH ?? './config/sites.json';
const historyPath = process.env.DISCOVERY_HISTORY_PATH ?? './config/discovery-history.json';
const publicDir = process.env.PUBLIC_DIR ?? './dist';
const timeoutMs = Number(process.env.REQUEST_TIMEOUT_MS ?? 8000);
const degradedAfterMs = Number(process.env.DEGRADED_AFTER_MS ?? 1000);
const dnsRecheckAttempts = Math.max(2, Math.min(10, Number(process.env.DNS_RECHECK_ATTEMPTS ?? 5)));
const dnsRecheckDelayMs = Math.max(0, Math.min(2000, Number(process.env.DNS_RECHECK_DELAY_MS ?? 120)));
const monitorIntervalMs = Math.max(5000, Number(process.env.MONITOR_INTERVAL_MS ?? 30000) || 30000);

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const siteIdPattern = /^[a-z0-9](?:[a-z0-9_-]{0,62})$/;
const dnsNamePattern = /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;

export class SiteValidationError extends Error {}

export function normalizeSite(site, index) {
  const label = `Site at index ${index}`;
  if (!site || typeof site !== 'object' || Array.isArray(site)) {
    throw new SiteValidationError(`${label} must be an object`);
  }
  const unknownFields = Object.keys(site).filter((key) => !['id', 'name', 'url', 'expectedDnsTarget', 'environment', 'monitorType'].includes(key));
  if (unknownFields.length > 0) throw new SiteValidationError(`${label} has unknown fields: ${unknownFields.join(', ')}`);
  if (typeof site.id !== 'string' || !siteIdPattern.test(site.id)) {
    throw new SiteValidationError(`${label} has an invalid id`);
  }
  if (typeof site.name !== 'string' || site.name.trim().length === 0 || site.name.trim().length > 120) {
    throw new SiteValidationError(`${label} has an invalid name`);
  }
  if (typeof site.url !== 'string' || site.url.length > 2048) {
    throw new SiteValidationError(`${label} has an invalid url`);
  }
  const rawUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(site.url) ? site.url : `https://${site.url}`;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SiteValidationError(`${label} has an invalid url`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
    throw new SiteValidationError(`${label} url must be an HTTP(S) URL without credentials`);
  }
  const inferredEnvironment = url.hostname.endsWith('bgx-digital.com') ? 'testing' : 'production';
  const environment = site.environment ?? inferredEnvironment;
  if (!['testing', 'production'].includes(environment)) throw new SiteValidationError(`${label} has an invalid environment`);
  const monitorType = site.monitorType ?? 'dns';
  if (!['dns', 'datacenter'].includes(monitorType)) throw new SiteValidationError(`${label} has an invalid monitorType`);
  let expectedDnsTarget;
  if (site.expectedDnsTarget !== undefined) {
    if (typeof site.expectedDnsTarget !== 'string') {
      throw new SiteValidationError(`${label} has an invalid expectedDnsTarget`);
    }
    expectedDnsTarget = site.expectedDnsTarget.trim().replace(/\.$/, '').toLowerCase();
    if (!dnsNamePattern.test(expectedDnsTarget)) {
      throw new SiteValidationError(`${label} has an invalid expectedDnsTarget`);
    }
  }
  return {
    id: site.id,
    name: site.name.trim(),
    url: url.toString(),
    environment,
    monitorType,
    ...(expectedDnsTarget ? { expectedDnsTarget } : {}),
  };
}

export function detectDataCenter(sessionId) {
  if (typeof sessionId !== 'string') return undefined;
  const routingSegments = sessionId.toLowerCase().split('.');
  for (const segment of routingSegments) {
    const match = segment.match(/^((bgdc|bgca)[a-z-]*?(\d+))/i);
    if (!match) continue;
    const code = match[2].toUpperCase();
    return {
      code,
      location: code === 'BGDC' ? 'Clayton' : 'Divisa',
      countryCode: 'PA',
      countryName: 'Panamá',
      nodeId: match[1].toUpperCase(),
      nodeNumber: match[3],
    };
  }
  return undefined;
}

function sessionIdFrom(response) {
  const values = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie') ?? ''];
  for (const value of values) {
    const match = value.match(/(?:^|[,;]\s*)JSESSIONID=([^;,\s]+)/i);
    if (match) return match[1];
  }
  return undefined;
}

async function fetchWithDataCenter(url, fetchImpl = fetch) {
  const original = new URL(url);
  let current = original;
  let sessionId;
  const started = Date.now();
  for (let redirects = 0; redirects <= 8; redirects += 1) {
    const response = await fetchImpl(current, {
      redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'VigilantMonitor/1.0' },
    });
    sessionId ??= sessionIdFrom(response);
    if (![301, 302, 303, 307, 308].includes(response.status)) return { response, sessionId, latencyMs: Date.now() - started };
    const location = response.headers.get('location');
    if (!location) return { response, sessionId, latencyMs: Date.now() - started };
    const next = new URL(location, current);
    if (next.origin !== original.origin) throw new Error('Cross-origin redirect rejected');
    current = next;
  }
  throw new Error('Too many redirects');
}

export async function probeDataCenter(url, attempts = dnsRecheckAttempts, fetchImpl = fetch, delayMs = dnsRecheckDelayMs) {
  const probes = [];
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0 && delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    try {
      probes.push(await fetchWithDataCenter(url, fetchImpl));
    } catch (error) {
      lastError = error;
    }
  }
  if (probes.length === 0) throw lastError ?? new Error('Data center probe failed');
  const dataCenters = [...new Map(probes
    .map(({ sessionId }) => detectDataCenter(sessionId))
    .filter(Boolean)
    .map((dataCenter) => [dataCenter.nodeId, dataCenter])).values()];
  return { response: probes[0].response, dataCenters, latencyMs: Math.round(probes.reduce((sum, probe) => sum + probe.latencyMs, 0) / probes.length) };
}

export function monitorStatusFor(monitorType, response, latencyMs) {
  const reachable = response.ok || [401, 403].includes(response.status);
  if (!reachable) return 'down';
  return latencyMs > degradedAfterMs ? 'degraded' : 'healthy';
}

export function validateSites(parsed) {
  if (!Array.isArray(parsed)) throw new SiteValidationError('sites must be a JSON array');
  if (parsed.length > 500) throw new SiteValidationError('sites cannot contain more than 500 entries');
  const sites = parsed.map(normalizeSite);
  const ids = new Set();
  for (const site of sites) {
    if (ids.has(site.id)) throw new SiteValidationError(`Duplicate site id: ${site.id}`);
    ids.add(site.id);
  }
  return sites;
}

export async function loadSites(path = configPath) {
  return validateSites(JSON.parse(await readFile(path, 'utf8')));
}

export async function saveSites(sites, path = configPath) {
  const validated = validateSites(sites);
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(validated, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, path);
  } catch (error) {
    try {
      await unlink(temporaryPath);
    } catch {
      // El archivo temporal puede no existir o no ser removible.
    }
    throw error;
  }
  return validated;
}

const historyWrites = new Map();

function emptyDiscoveryHistory() {
  return { version: 1, sites: {} };
}

function normalizeHistoryTarget(target) {
  if (!target || typeof target !== 'object' || typeof target.target !== 'string') return undefined;
  if (typeof target.firstSeen !== 'string' || typeof target.lastSeen !== 'string') return undefined;
  return {
    target: target.target,
    firstSeen: target.firstSeen,
    lastSeen: target.lastSeen,
    active: target.active === true,
    ...(typeof target.source === 'string' ? { source: target.source } : {}),
    ...(typeof target.recordType === 'string' ? { recordType: target.recordType } : {}),
    ...(target.cloud && typeof target.cloud === 'object' ? { cloud: target.cloud } : {}),
    ...(target.dataCenter && typeof target.dataCenter === 'object' ? { dataCenter: target.dataCenter } : {}),
  };
}

export async function loadDiscoveryHistory(path = historyPath) {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8'));
    if (!parsed || parsed.version !== 1 || !parsed.sites || typeof parsed.sites !== 'object' || Array.isArray(parsed.sites)) {
      return emptyDiscoveryHistory();
    }
    const sites = {};
    for (const [id, entry] of Object.entries(parsed.sites)) {
      if (!entry || typeof entry !== 'object' || typeof entry.hostname !== 'string' || !Array.isArray(entry.targets)) continue;
      sites[id] = { hostname: entry.hostname, targets: entry.targets.map(normalizeHistoryTarget).filter(Boolean) };
    }
    return { version: 1, sites };
  } catch {
    // Un archivo inexistente o corrupto comienza un historial limpio. El
    // siguiente snapshot válido lo reemplaza atómicamente.
    return emptyDiscoveryHistory();
  }
}

async function writeDiscoveryHistory(history, path = historyPath) {
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(history, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, path);
  } catch (error) {
    try { await unlink(temporaryPath); } catch { /* El temporal puede no existir. */ }
    throw error;
  }
}

function serializeDiscoveredTarget(site, discovered) {
  return {
    target: discovered.target,
    firstSeen: site.checkedAt,
    lastSeen: site.checkedAt,
    active: true,
    ...(discovered.source ? { source: discovered.source } : {}),
    ...(discovered.recordType ?? site.recordType ? { recordType: discovered.recordType ?? site.recordType } : {}),
    ...(discovered.cloud ? { cloud: discovered.cloud } : {}),
    ...(discovered.dataCenter ? { dataCenter: discovered.dataCenter } : {}),
  };
}

export function mergeDiscoveryHistory(history, checkedSites) {
  const next = emptyDiscoveryHistory();
  for (const site of checkedSites) {
    const hostname = new URL(site.url).hostname.toLowerCase();
    const priorEntry = history.sites[site.id];
    // Un ID reutilizado para otro DNS representa un registro nuevo.
    const matchingPriorTargets = priorEntry?.hostname?.toLowerCase() === hostname ? priorEntry.targets : [];
    // Versiones anteriores guardaban el CNAME tf*.bgeneral.com como si fuera
    // un nodo físico. En monitores de data center solo conservamos entradas
    // que provienen de un identificador de nodo detectado en la cookie.
    const priorTargets = site.monitorType === 'datacenter'
      ? matchingPriorTargets.filter((target) => target.dataCenter)
      : matchingPriorTargets;
    const observations = site.detectedDnsTargets;
    // Si DNS falló por completo no convertimos destinos sanos en inactivos.
    const targets = priorTargets.map((target) => ({ ...target, ...(observations?.length || site.deactivateMissingTargets ? { active: false } : {}) }));
    for (const observation of observations ?? []) {
      const discovered = serializeDiscoveredTarget(site, observation);
      const index = targets.findIndex((target) => target.target.toLowerCase() === discovered.target.toLowerCase());
      if (index >= 0) {
        targets[index] = { ...targets[index], ...discovered, firstSeen: targets[index].firstSeen };
      } else {
        targets.push(discovered);
      }
    }
    next.sites[site.id] = { hostname, targets };
  }
  return next;
}

export function updateDiscoveryHistory(checkedSites, path = historyPath) {
  const previous = historyWrites.get(path) ?? Promise.resolve();
  const pending = previous.catch(() => {}).then(async () => {
    const current = await loadDiscoveryHistory(path);
    const next = mergeDiscoveryHistory(current, checkedSites);
    await writeDiscoveryHistory(next, path);
    return next;
  });
  historyWrites.set(path, pending);
  return pending.finally(() => {
    if (historyWrites.get(path) === pending) historyWrites.delete(path);
  });
}

export function detectCloudTarget(target) {
  const normalizedTarget = target.replace(/\.$/, '');
  const apiGatewayMatch = normalizedTarget.match(/\.execute-api\.([a-z\d-]+)\.amazonaws\.com$/i);
  const loadBalancerMatch = normalizedTarget.match(/\.elb\.([a-z\d-]+)\.amazonaws\.com$/i);
  const match = apiGatewayMatch ?? loadBalancerMatch;
  if (!match) return undefined;

  const region = match[1].toLowerCase();
  const geography = awsRegions[region] ?? unknownRegion(region);
  return {
    provider: 'AWS',
    service: apiGatewayMatch ? 'API Gateway' : 'Elastic Load Balancing',
    region,
    ...geography,
    target: normalizedTarget,
  };
}

export async function resolveDnsRoute(hostname, dns = { lookup, resolveCname }, expectedDnsTarget) {
  const cnameChain = [];
  const visited = new Set([hostname.toLowerCase()]);
  const queue = [{ hostname, depth: 0 }];
  const terminalTargets = [];
  const addressSet = new Set();

  while (queue.length > 0 && visited.size <= 20) {
    const current = queue.shift();
    let aliases;
    try {
      aliases = await dns.resolveCname(current.hostname);
    } catch {
      aliases = [];
    }
    const nextAliases = [...new Set((aliases ?? []).map((alias) => alias.replace(/\.$/, '')).filter(Boolean))];
    if (nextAliases.length > 0 && current.depth < 10) {
      for (const next of nextAliases) {
        const key = next.toLowerCase();
        if (visited.has(key)) continue;
        visited.add(key);
        cnameChain.push(next);
        queue.push({ hostname: next, depth: current.depth + 1 });
      }
      continue;
    }
    try {
      const resolved = await dns.lookup(current.hostname, { all: true });
      for (const { address } of resolved) addressSet.add(address);
      if (current.depth > 0 || resolved.length > 0) terminalTargets.push(current.hostname);
    } catch {
      // Un CNAME terminal observado sigue siendo evidencia aun sin direcciones.
      if (current.depth > 0) terminalTargets.push(current.hostname);
    }
  }

  const observedTargets = [...new Set(terminalTargets)];
  const observedTarget = cnameChain.length > 0 ? observedTargets[0] : undefined;
  const configuredTarget = expectedDnsTarget?.replace(/\.$/, '');
  const dnsTarget = observedTarget ?? configuredTarget ?? hostname;
  let targetVerification;

  if (configuredTarget) {
    if (observedTarget) {
      targetVerification = observedTargets.some((target) => target.toLowerCase() === configuredTarget.toLowerCase()) ? 'match' : 'mismatch';
    } else {
      try {
        const configuredAddresses = (await dns.lookup(configuredTarget, { all: true })).map(({ address }) => address);
        const addresses = [...addressSet];
        if (addresses.length > 0 && configuredAddresses.length > 0) {
          targetVerification = addresses.some((address) => configuredAddresses.includes(address)) ? 'match' : 'mismatch';
        } else {
          targetVerification = 'unverified';
        }
      } catch {
        targetVerification = 'unverified';
      }
    }
  }

  return {
    cnameChain,
    observedTargets,
    dnsTarget,
    dnsTargetSource: observedTarget ? 'observed' : configuredTarget ? 'configured' : 'observed',
    expectedDnsTarget: configuredTarget,
    targetVerification,
    addresses: [...addressSet],
    cloud: detectCloudTarget(dnsTarget),
  };
}

export async function resolveDnsRoutes(hostname, expectedDnsTarget, attempts = 1, resolver = resolveDnsRoute, delayMs = dnsRecheckDelayMs) {
  const samples = [];
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0 && delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    samples.push(await resolver(hostname, undefined, expectedDnsTarget));
  }
  return mergeDnsRouteSamples(samples);
}

function mergeDnsRouteSamples(samples) {
  const first = samples[0];
  const cnameSamples = samples.filter((sample) => (sample.cnameChain?.length ?? 0) > 0);
  const targetSamples = cnameSamples.length > 0 ? cnameSamples : samples;
  const observedTargets = [...new Set(targetSamples.flatMap((sample) => sample.observedTargets ?? []))];
  const cnameChain = [...new Set(samples.flatMap((sample) => sample.cnameChain ?? []))];
  const addresses = [...new Set(samples.flatMap((sample) => sample.addresses ?? []))];
  const dnsTarget = observedTargets[0] ?? first.dnsTarget;
  const verifications = samples.map((sample) => sample.targetVerification).filter(Boolean);
  const targetVerification = verifications.includes('match') ? 'match' : verifications.includes('mismatch') ? 'mismatch' : first.targetVerification;
  return { ...first, cnameChain, observedTargets, addresses, dnsTarget, targetVerification, cloud: detectCloudTarget(dnsTarget) };
}

async function resolveDnsAcrossAuthorities(hostname, expectedDnsTarget) {
  const samples = [await resolveDnsRoutes(hostname, expectedDnsTarget, dnsRecheckAttempts)];
  const labels = hostname.split('.');
  let nameservers = [];
  for (let index = 1; index < labels.length - 1 && nameservers.length === 0; index += 1) {
    try { nameservers = await resolveNs(labels.slice(index).join('.')); } catch { /* probar el dominio padre */ }
  }
  const serverAddresses = (await Promise.all(nameservers.map(async (nameserver) => {
    try { return (await lookup(nameserver, { all: true })).map(({ address }) => address); } catch { return []; }
  }))).flat();
  const authoritative = await Promise.allSettled(serverAddresses.slice(0, 8).map(async (serverAddress) => {
    const resolver = new Resolver({ timeout: 1000, tries: 1 });
    resolver.setServers([serverAddress]);
    return resolveDnsRoute(hostname, { resolveCname: (name) => resolver.resolveCname(name), lookup }, expectedDnsTarget);
  }));
  for (const result of authoritative) if (result.status === 'fulfilled') samples.push(result.value);
  return mergeDnsRouteSamples(samples);
}

async function checkSite(site, options = {}) {
  const started = Date.now();
  let dns = { cnameChain: [], observedTargets: [], dnsTarget: new URL(site.url).hostname, addresses: [], cloud: undefined };
  try {
    const hostname = new URL(site.url).hostname;
    dns = options.authoritativeProbe
      ? await resolveDnsAcrossAuthorities(hostname, site.expectedDnsTarget)
      : await resolveDnsRoutes(hostname, site.expectedDnsTarget, options.dnsAttempts ?? 1);
  } catch {
    // El error HTTP/DNS se reporta en el resultado del fetch.
  }

  try {
    const probe = site.monitorType === 'datacenter'
      ? await probeDataCenter(site.url, options.dataCenterAttempts ?? dnsRecheckAttempts, options.fetchImpl, options.dataCenterDelayMs ?? dnsRecheckDelayMs)
      : { response: await (options.fetchImpl ?? fetch)(site.url, {
          redirect: 'follow', signal: AbortSignal.timeout(timeoutMs),
          headers: { 'user-agent': 'VigilantMonitor/1.0' },
        }) };
    const response = probe.response;
    const latencyMs = site.monitorType === 'datacenter' ? probe.latencyMs : Date.now() - started;
    const recordType = dns.dnsTargetSource === 'configured' ? 'A ALIAS' : dns.cnameChain.length > 0 ? 'CNAME' : dns.addresses.some((value) => value.includes(':')) ? 'AAAA/A' : 'A';
    const detectedDnsTargets = site.monitorType === 'datacenter'
      ? probe.dataCenters.map((dataCenter) => ({ target: dataCenter.nodeId, recordType: dataCenter.code, dataCenter }))
      : dns.dnsTargetSource === 'configured' && dns.targetVerification === 'match'
        ? [{ target: dns.dnsTarget, source: 'configured', cloud: dns.cloud }]
        : dns.observedTargets.map((target) => ({ target, source: 'observed', cloud: detectCloudTarget(target) }));
    return {
      ...site,
      status: monitorStatusFor(site.monitorType, response, latencyMs),
      statusCode: response.status,
      latencyMs,
      checkedAt: new Date().toISOString(),
      recordType,
      detectedDnsTargets,
      dnsValues: dns.addresses,
      cnameChain: dns.cnameChain,
      dnsTarget: dns.dnsTarget,
      dnsTargetSource: dns.dnsTargetSource,
      expectedDnsTarget: dns.expectedDnsTarget,
      targetVerification: dns.targetVerification,
      cloud: dns.cloud,
      ...(site.monitorType === 'datacenter' ? {
        dataCenter: probe.dataCenters[0],
        dataCenters: probe.dataCenters,
        deactivateMissingTargets: true,
      } : {}),
    };
  } catch (error) {
    const recordType = dns.dnsTargetSource === 'configured' ? 'A ALIAS' : dns.cnameChain.length > 0 ? 'CNAME' : undefined;
    const detectedDnsTargets = dns.dnsTargetSource === 'configured' && dns.targetVerification === 'match'
        ? [{ target: dns.dnsTarget, source: 'configured', cloud: dns.cloud }]
        : dns.observedTargets.map((target) => ({ target, source: 'observed', cloud: detectCloudTarget(target) }));
    return {
      ...site,
      status: 'down',
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
      recordType,
      detectedDnsTargets,
      dnsValues: dns.addresses,
      cnameChain: dns.cnameChain,
      dnsTarget: dns.dnsTarget,
      dnsTargetSource: dns.dnsTargetSource,
      expectedDnsTarget: dns.expectedDnsTarget,
      targetVerification: dns.targetVerification,
      cloud: dns.cloud,
      error: error instanceof Error ? error.message : 'Request failed',
    };
  }
}

async function collectSnapshot(path = configPath, discoveryHistoryPath = historyPath) {
  const sites = await loadSites(path);
  const knownHistory = await loadDiscoveryHistory(discoveryHistoryPath);
  const checkedSites = await Promise.all(sites.map((site) => {
    const knownTargets = knownHistory.sites[site.id]?.targets ?? [];
    return checkSite(site, { dnsAttempts: knownTargets.length > 1 ? dnsRecheckAttempts : 1, authoritativeProbe: knownTargets.length > 1 });
  }));
  const history = await updateDiscoveryHistory(checkedSites, discoveryHistoryPath);
  return {
    sourceId: 'container-local',
    domainName: 'bgx-digital.com',
    recordsCount: sites.length,
    checkedAt: new Date().toISOString(),
    sites: checkedSites.map((site) => {
      const { detectedDnsTargets: _detectedDnsTargets, deactivateMissingTargets: _deactivateMissingTargets, ...publicSite } = site;
      const targets = history.sites[site.id]?.targets ?? [];
      return site.monitorType === 'datacenter' ? { ...publicSite, dataCenterNodes: targets } : { ...publicSite, dnsTargets: targets };
    }),
  };
}

function streamSnapshot(snapshot, response) {
  const { sites, ...base } = snapshot;
  response.writeHead(200, {
    'content-type': 'application/x-ndjson; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  response.write(`${JSON.stringify({ type: 'start', snapshot: { ...base, sites: [] } })}\n`);
  for (const site of sites) {
    if (!response.destroyed) response.write(`${JSON.stringify({ type: 'site', site })}\n`);
  }
  if (!response.destroyed) response.end(`${JSON.stringify({ type: 'complete', snapshot })}\n`);
}

export function createMonitoringService(options = {}) {
  const sitesConfigPath = options.sitesConfigPath ?? configPath;
  const discoveryHistoryPath = options.discoveryHistoryPath ?? historyPath;
  const intervalMs = Math.max(5000, Number(options.intervalMs ?? monitorIntervalMs) || monitorIntervalMs);
  const collector = options.collector ?? (() => collectSnapshot(sitesConfigPath, discoveryHistoryPath));
  const onError = options.onError ?? ((error) => console.error('Monitoring refresh failed:', error));
  let latestSnapshot;
  let inFlight;
  let timer;
  let started = false;

  const refresh = () => {
    if (inFlight) return inFlight;
    inFlight = Promise.resolve()
      .then(() => collector())
      .then((snapshot) => {
        latestSnapshot = snapshot;
        return snapshot;
      })
      .finally(() => { inFlight = undefined; });
    return inFlight;
  };

  const refreshAfterCurrent = async () => {
    if (inFlight) {
      try { await inFlight; } catch { /* La nueva ronda reintentará con la configuración actual. */ }
    }
    return refresh();
  };

  const requestRefresh = () => {
    void refreshAfterCurrent().catch(onError);
  };

  const waitForSnapshot = async () => {
    if (latestSnapshot) return latestSnapshot;
    if (inFlight) {
      try { await inFlight; } catch { /* El handler devolverá 503 mientras no exista un snapshot válido. */ }
    }
    return latestSnapshot;
  };

  const start = () => {
    if (started) return;
    started = true;
    void refresh().catch(onError);
    timer = setInterval(() => void refresh().catch(onError), intervalMs);
    timer.unref?.();
  };

  const stop = () => {
    started = false;
    if (timer) clearInterval(timer);
    timer = undefined;
  };

  return {
    start,
    stop,
    refresh,
    refreshAfterCurrent,
    requestRefresh,
    waitForSnapshot,
    getLatestSnapshot: () => latestSnapshot,
    get intervalMs() { return intervalMs; },
  };
}

async function serveStatic(pathname, response) {
  const requested = pathname === '/' ? 'index.html' : pathname.slice(1);
  const safePath = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, '');
  try {
    const body = await readFile(join(publicDir, safePath));
    const isHtml = extname(safePath) === '.html';
    response.writeHead(200, { 'content-type': contentTypes[extname(safePath)] ?? 'application/octet-stream', 'cache-control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable' });
    response.end(body);
  } catch {
    const body = await readFile(join(publicDir, 'index.html'));
    response.writeHead(200, { 'content-type': contentTypes['.html'], 'cache-control': 'no-cache' });
    response.end(body);
  }
}

function sendJson(response, statusCode, body, headers = {}) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8', ...headers });
  response.end(JSON.stringify(body));
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new SiteValidationError('Request body exceeds 1 MiB');
    chunks.push(chunk);
  }
  if (chunks.length === 0) throw new SiteValidationError('Request body is required');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new SiteValidationError('Request body must contain valid JSON');
  }
}

export function createRequestHandler(options = {}) {
  const sitesConfigPath = options.sitesConfigPath ?? configPath;
  const discoveryHistoryPath = options.discoveryHistoryPath ?? (options.sitesConfigPath
    ? join(dirname(sitesConfigPath), 'discovery-history.json')
    : historyPath);
  const monitoringService = options.monitoringService ?? createMonitoringService({ sitesConfigPath, discoveryHistoryPath });
  return async (request, response) => {
    try {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (pathname === '/healthz') {
        response.writeHead(200, { 'content-type': 'application/json' });
        return response.end(JSON.stringify({ status: 'ok' }));
      }
      if (pathname === '/status') {
        const snapshot = await monitoringService.waitForSnapshot();
        if (!snapshot) return sendJson(response, 503, { error: 'Monitoring snapshot is not available yet' }, { 'cache-control': 'no-store', 'retry-after': String(Math.ceil(monitoringService.intervalMs / 1000)) });
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return response.end(JSON.stringify(snapshot));
      }
      if (pathname === '/status/stream') {
        const snapshot = await monitoringService.waitForSnapshot();
        if (!snapshot) return sendJson(response, 503, { error: 'Monitoring snapshot is not available yet' }, { 'cache-control': 'no-store', 'retry-after': String(Math.ceil(monitoringService.intervalMs / 1000)) });
        return streamSnapshot(snapshot, response);
      }
      if (pathname === '/sites') {
        if (request.method === 'GET') {
          return sendJson(response, 200, { sites: await loadSites(sitesConfigPath) }, { 'cache-control': 'no-store' });
        }
        if (request.method === 'PUT') {
          const payload = await readJsonBody(request);
          if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some((key) => key !== 'sites')) {
            throw new SiteValidationError('Request body must be an object containing only sites');
          }
          const sites = await saveSites(payload.sites, sitesConfigPath);
          await updateDiscoveryHistory(sites.map((site) => ({ ...site, detectedDnsTargets: [] })), discoveryHistoryPath);
          monitoringService.requestRefresh();
          return sendJson(response, 200, { sites }, { 'cache-control': 'no-store' });
        }
        return sendJson(response, 405, { error: 'Method not allowed' }, { allow: 'GET, PUT' });
      }
      await serveStatic(pathname, response);
    } catch (error) {
      const statusCode = error instanceof SiteValidationError ? 400 : 500;
      sendJson(response, statusCode, { error: error instanceof Error ? error.message : 'Internal server error' });
    }
  };
}

export function createApplicationServer(options) {
  const resolvedOptions = options ?? {};
  const sitesConfigPath = resolvedOptions.sitesConfigPath ?? configPath;
  const discoveryHistoryPath = resolvedOptions.discoveryHistoryPath ?? (resolvedOptions.sitesConfigPath
    ? join(dirname(sitesConfigPath), 'discovery-history.json')
    : historyPath);
  const monitoringService = resolvedOptions.monitoringService ?? createMonitoringService({
    sitesConfigPath,
    discoveryHistoryPath,
    intervalMs: resolvedOptions.monitorIntervalMs,
  });
  const server = createServer(createRequestHandler({ ...resolvedOptions, monitoringService }));
  server.on('listening', () => monitoringService.start());
  server.on('close', () => monitoringService.stop());
  return server;
}

const server = createApplicationServer();

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  server.listen(port, '0.0.0.0', () => {
    console.log(`Vigilant server listening on http://0.0.0.0:${port}`);
  });
}
