import { demoSnapshot } from './demo-data';
import type { SiteConfig, SiteMonitor, TopologySnapshot } from '../types';

const configuredApiUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, '');
// En producción, UI y API viven en el mismo contenedor. En desarrollo, una
// variable vacía conserva el modo demo existente.
const API_URL = configuredApiUrl ?? '';
const SAVE_TIMEOUT_MS = 15_000;
export const shouldUseDemoMode = (apiUrl: string | undefined, isProduction: boolean) => !apiUrl && !isProduction;
const DEMO_MODE = shouldUseDemoMode(configuredApiUrl, import.meta.env.PROD);

export const isDemoMode = DEMO_MODE;

export async function getSnapshot(signal?: AbortSignal): Promise<TopologySnapshot> {
  if (DEMO_MODE) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    return { ...demoSnapshot, checkedAt: new Date().toISOString() };
  }

  const response = await fetch(`${API_URL}/status`, { signal });
  if (!response.ok) throw new Error(`API respondió ${response.status}`);
  return response.json() as Promise<TopologySnapshot>;
}

type StreamMessage =
  | { type: 'start'; snapshot: TopologySnapshot }
  | { type: 'site'; site: SiteMonitor }
  | { type: 'complete'; snapshot: TopologySnapshot };

export async function streamSnapshot(onSite: (base: Omit<TopologySnapshot, 'sites'>, site: SiteMonitor) => void, signal?: AbortSignal): Promise<TopologySnapshot> {
  if (DEMO_MODE) return getSnapshot(signal);
  const response = await fetch(`${API_URL}/status/stream`, { signal, headers: { accept: 'application/x-ndjson' } });
  if (!response.ok || !response.body) throw new Error(`API respondió ${response.status}`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let base: Omit<TopologySnapshot, 'sites'> | undefined;
  let complete: TopologySnapshot | undefined;
  const consume = (line: string) => {
    if (!line.trim()) return;
    const message = JSON.parse(line) as StreamMessage;
    if (message.type === 'start') {
      const { sites: _sites, ...snapshotBase } = message.snapshot;
      base = snapshotBase;
    } else if (message.type === 'site' && base) onSite(base, message.site);
    else if (message.type === 'complete') complete = message.snapshot;
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    lines.forEach(consume);
    if (done) break;
  }
  consume(buffer);
  if (!complete) throw new Error('La transmisión terminó antes de completar el snapshot');
  return complete;
}

export async function getSites(): Promise<SiteConfig[]> {
  const response = await fetch(`${API_URL ?? ''}/sites`);
  if (!response.ok) throw new Error(`No se pudo cargar el registro DNS (${response.status})`);
  const body = await response.json() as { sites: SiteConfig[] };
  return body.sites;
}

export async function saveSites(sites: SiteConfig[]): Promise<SiteConfig[]> {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), SAVE_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${API_URL ?? ''}/sites`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sites }),
      signal: controller.signal,
    });
  } catch (cause) {
    if ((cause as Error).name === 'AbortError') {
      throw new Error('El servidor tardó demasiado en confirmar el guardado. Verifica el registro antes de reintentar.');
    }
    throw cause;
  } finally {
    globalThis.clearTimeout(timeout);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error ?? `No se pudo guardar el registro DNS (${response.status})`);
  }
  const body = await response.json() as { sites: SiteConfig[] };
  return body.sites;
}
