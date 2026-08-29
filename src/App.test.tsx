import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { shouldUseDemoMode } from './lib/api';
import { CountryFlag } from './components/CountryFlag';
import { Topology } from './components/Topology';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('App', () => {
  it('renders the Canadian flag independently of emoji support', () => {
    render(<CountryFlag countryCode="CA" countryName="Canadá" />);
    expect(screen.getByRole('img', { name: 'Bandera de Canadá' })).toBeInTheDocument();
  });

  it('renders the Brazilian flag independently of emoji support', () => {
    render(<CountryFlag countryCode="BR" countryName="Brasil" />);
    expect(screen.getByRole('img', { name: 'Bandera de Brasil' })).toBeInTheDocument();
  });

  it('uses the same-origin API instead of demo data in production', () => {
    expect(shouldUseDemoMode(undefined, true)).toBe(false);
    expect(shouldUseDemoMode(undefined, false)).toBe(true);
  });

  it('renders the monitoring dashboard', () => {
    const { container } = render(<App />);
    expect(container.querySelector('.MuiAppBar-root')).toBeInTheDocument();
    expect(container.querySelector('.MuiPaper-root')).toBeInTheDocument();
    expect(screen.getByText('Topología de servicios')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Pruebas/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText('BA Alpha API').length).toBeGreaterThan(0);
  });

  it('renders every detected data center node in its own box using the complete name', () => {
    const dataCenter = { code: 'BGDC' as const, location: 'Clayton' as const, countryCode: 'PA' as const, countryName: 'Panamá' as const };
    render(<Topology snapshot={{
      sourceId: 'test', domainName: 'bgeneral.com', recordsCount: 1, checkedAt: '2026-08-09T12:00:00.000Z',
      sites: [{
        id: 'zona-segura', name: 'Zona Segura', url: 'https://zonasegurac.bgeneral.com/', environment: 'production', monitorType: 'datacenter', status: 'healthy',
        dataCenterNodes: [
          { target: 'legacy-dns.example.com', active: false, firstSeen: '2026-08-08T12:00:00.000Z', lastSeen: '2026-08-08T12:00:00.000Z' },
          ...['01', '02'].map((nodeNumber) => ({
            target: `BGDCBELLAPP${nodeNumber}`, active: true, firstSeen: '2026-08-09T12:00:00.000Z', lastSeen: '2026-08-09T12:00:00.000Z',
            dataCenter: { ...dataCenter, nodeId: `BGDCBELLAPP${nodeNumber}`, nodeNumber },
          })),
        ],
      }],
    }} />);
    expect(document.querySelector('.topology-canvas')).not.toHaveAttribute('style');
    expect(screen.getByText('bgdcbellapp01')).toBeInTheDocument();
    expect(screen.getByText('bgdcbellapp02')).toBeInTheDocument();
    expect(screen.queryByText('legacy-dns.example.com')).not.toBeInTheDocument();
  });

  it('edits the DNS registry and persists it', async () => {
    const sites = [{ id: 'ba-alpha-api', name: 'BA Alpha API', url: 'https://ba-alpha-api.bgx-digital.com/' }];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'PUT') return new Response(init.body, { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ sites }), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'DNS registrados' }));
    const nameInput = await screen.findByDisplayValue('BA Alpha API');
    fireEvent.change(nameInput, { target: { value: 'BA Alpha API editada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/sites', expect.objectContaining({ method: 'PUT' })));
    expect(await screen.findByText('Configuración guardada. El monitoreo se está actualizando en segundo plano.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'DNS registrados' })).toHaveAttribute('aria-selected', 'true');
  });
});
