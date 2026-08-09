import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { getSites, saveSites } from '../lib/api';
import type { SiteConfig } from '../types';

export function DnsRegistry({ onSaved }: { onSaved: () => Promise<void> }) {
  const [sites, setSites] = useState<SiteConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    void getSites()
      .then((result) => { setSites(result); setError(undefined); })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false));
  }, []);

  const update = (index: number, field: keyof SiteConfig, value: string) => {
    setSites((current) => current.map((site, siteIndex) => siteIndex === index ? { ...site, [field]: value } : site));
    setMessage(undefined);
  };

  const add = () => {
    setSites((current) => [...current, { id: `dns-${Date.now()}`, name: '', url: '', environment: 'testing', monitorType: 'dns' }]);
    setMessage(undefined);
  };

  const remove = (index: number) => {
    if (!window.confirm(`¿Eliminar ${sites[index].name || sites[index].url || 'este DNS'}? El cambio se aplicará al guardar.`)) return;
    setSites((current) => current.filter((_, siteIndex) => siteIndex !== index));
    setMessage(undefined);
  };

  const submit = async () => {
    setSaving(true);
    setError(undefined);
    try {
      setSites(await saveSites(sites));
      await onSaved();
      setMessage('Registro guardado. El dashboard ya fue actualizado.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="registry-view">
      <div className="title-row registry-title">
        <div><span className="eyebrow">CONFIGURATION / JSON REGISTRY</span><h1>DNS registry</h1><p>Administra los endpoints que consulta el monitor.</p></div>
        <div className="title-actions"><button className="secondary-button" onClick={add}><Plus size={16} />Agregar DNS</button><button className="refresh-button" onClick={() => void submit()} disabled={saving || loading}><Save size={16} />{saving ? 'Guardando…' : 'Guardar cambios'}</button></div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {message && <div className="success-banner">{message}</div>}

      <section className="panel registry-panel">
        <div className="registry-head"><span>Nombre y clasificación</span><span>DNS / URL</span><span>Target esperado (opcional)</span><span /></div>
        {loading ? <div className="registry-empty">Cargando registro…</div> : sites.length === 0 ? <div className="registry-empty">No hay DNS registrados.</div> : sites.map((site, index) => (
          <div className="registry-row" key={`${site.id}-${index}`}>
            <label><span>Nombre</span><input value={site.name} onChange={(event) => update(index, 'name', event.target.value)} placeholder="Authentication API" /><div className="registry-selects"><select aria-label={`Ambiente de ${site.name || site.id}`} value={site.environment} onChange={(event) => update(index, 'environment', event.target.value)}><option value="testing">Pruebas</option><option value="production">Producción</option></select><select aria-label={`Tipo de ${site.name || site.id}`} value={site.monitorType} onChange={(event) => update(index, 'monitorType', event.target.value)}><option value="dns">DNS / cloud</option><option value="datacenter">Data center</option></select></div></label>
            <label><span>DNS / URL</span><input value={site.url} onChange={(event) => update(index, 'url', event.target.value)} placeholder="api.example.com" /></label>
            <label><span>Target esperado</span><input value={site.expectedDnsTarget ?? ''} onChange={(event) => update(index, 'expectedDnsTarget', event.target.value)} placeholder="d-example.execute-api.us-east-2.amazonaws.com" /></label>
            <button type="button" className="delete-button" onClick={() => remove(index)} aria-label={`Eliminar ${site.name || site.id}`} title="Eliminar"><Trash2 size={17} /></button>
          </div>
        ))}
      </section>
    </section>
  );
}
