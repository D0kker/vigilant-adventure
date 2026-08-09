import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { shouldUseDemoMode } from './lib/api';
import { CountryFlag } from './components/CountryFlag';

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
    render(<App />);
    expect(screen.getByText('Topología de servicios')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Pruebas/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText('BA Alpha API').length).toBeGreaterThan(0);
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
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Dashboard' })).toHaveAttribute('aria-selected', 'true'));
  });
});
