'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';

// Settings → Kitchen Printer: printer IP / paper / copies, the print program's status,
// the print key for the manager PC, and Test Print.

const ago = (iso, now) => {
  if (!iso) return null;
  const s = Math.max(0, Math.round((new Date(now || Date.now()) - new Date(iso)) / 1000));
  if (s < 60) return `${s} sec ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
};

export default function KitchenPrinter() {
  const [st, setSt] = useState(null);
  const [form, setForm] = useState({ ip: '', port: 9100, width: 80, copies: 1, printCancelled: true });
  const [saving, setSaving] = useState(false);
  const [newKey, setNewKey] = useState('');

  const load = async (fillForm = false) => {
    try {
      const res = await axios.get('/api/kitchen-printer');
      setSt(res.data);
      if (fillForm) setForm({ ip: res.data.ip, port: res.data.port, width: res.data.width, copies: res.data.copies, printCancelled: res.data.printCancelled });
    } catch {
      setSt({ error: true });
    }
  };

  useEffect(() => {
    load(true);
    const t = setInterval(() => load(false), 10000);
    return () => clearInterval(t);
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await axios.put('/api/kitchen-printer', { ...form, port: Number(form.port), copies: Number(form.copies), width: Number(form.width) });
      setSt(res.data);
      toast.success('Printer settings saved');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const createKey = async () => {
    if (st?.keySet && !window.confirm('Create a NEW print key? The print program on the manager PC stops working until you paste the new key into its config.json.')) return;
    try {
      const res = await axios.post('/api/kitchen-printer/key');
      setNewKey(res.data.key);
      load(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not create the key');
    }
  };

  const testPrint = async () => {
    try {
      const res = await axios.post('/api/kitchen-printer/test');
      toast.success(res.data.message);
      setTimeout(() => load(false), 4000);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Test print failed');
    }
  };

  if (!st) return <div className="card"><div className="spinner" /></div>;
  if (st.error) {
    return (
      <div className="card">
        <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem' }}>Kitchen Printer</h3>
        <p className="text-sm text-muted">Could not load. Run the KOT printing SQL in Supabase first.</p>
      </div>
    );
  }

  const seenSecs = st.agentSeenAt ? (new Date(st.now) - new Date(st.agentSeenAt)) / 1000 : Infinity;
  const online = seenSecs < 30;
  const status = !st.keySet
    ? { color: '#718096', bg: '#F7FAFC', text: 'Not set up yet. Create a print key below.' }
    : online
      ? { color: '#276749', bg: '#F0FFF4', text: `Print program connected · ${ago(st.agentSeenAt, st.now)}` }
      : { color: '#C53030', bg: '#FFF5F5', text: st.agentSeenAt ? `Print program not seen for ${ago(st.agentSeenAt, st.now).replace(' ago', '')}. Is the manager PC on?` : 'Print program has never connected. Install it on the manager PC.' };

  return (
    <form className="card" onSubmit={save}>
      <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem', marginBottom: 4 }}>Kitchen Printer (KOT)</h3>
      <p className="text-sm text-muted" style={{ marginBottom: 12 }}>
        KOTs print automatically on the kitchen printer through the print program on the manager PC.
      </p>

      <div style={{ background: status.bg, color: status.color, border: `1px solid ${status.color}33`, borderRadius: 8, padding: '8px 12px', fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
        {online ? '🟢' : st.keySet ? '🔴' : '⚪'} {status.text}
      </div>
      {st.waiting > 0 && (
        <div style={{ background: '#FFFBEB', color: '#92400E', border: '1px solid #F6AD55', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 8 }}>
          <strong>{st.waiting} KOT{st.waiting > 1 ? 's' : ''} waiting to print</strong>
          {st.lastError ? <> · {st.lastError}</> : null}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px', gap: 10, marginTop: 8 }}>
        <div className="form-group">
          <label className="form-label" htmlFor="kp-ip">Printer IP address</label>
          <input id="kp-ip" className="form-input" placeholder="e.g. 192.168.1.50" inputMode="decimal"
            value={form.ip} onChange={e => setForm(p => ({ ...p, ip: e.target.value }))} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="kp-port">Port</label>
          <input id="kp-port" className="form-input" type="number" min="1" max="65535"
            value={form.port} onChange={e => setForm(p => ({ ...p, port: e.target.value }))} />
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="form-group">
          <label className="form-label" htmlFor="kp-width">Paper</label>
          <select id="kp-width" className="form-select" value={form.width} onChange={e => setForm(p => ({ ...p, width: Number(e.target.value) }))}>
            <option value={80}>80 mm (3 inch)</option>
            <option value={58}>58 mm (2 inch)</option>
          </select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="kp-copies">Copies per KOT</label>
          <select id="kp-copies" className="form-select" value={form.copies} onChange={e => setForm(p => ({ ...p, copies: Number(e.target.value) }))}>
            {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 14 }}>
        <input type="checkbox" checked={form.printCancelled} onChange={e => setForm(p => ({ ...p, printCancelled: e.target.checked }))} />
        Print a KOT when dishes are cancelled
      </label>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" disabled={saving} style={{ flex: 1 }}>{saving ? 'Saving…' : 'Save Printer'}</button>
        <button type="button" className="btn btn-ghost" onClick={testPrint} disabled={!st.keySet || !st.ip}>Test Print</button>
      </div>

      <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #EDF2F7' }}>
        <div className="form-label">Print key (for the manager PC)</div>
        <p className="text-sm text-muted" style={{ margin: '0 0 8px' }}>
          {st.keySet ? 'A print key is set. Create a new one only if you are setting up the program again.' : 'Create a key and paste it into print-agent\\config.json on the manager PC.'}
        </p>
        {newKey ? (
          <div style={{ background: '#FFFBEB', border: '1px solid #F6AD55', borderRadius: 8, padding: 10 }}>
            <div className="text-sm" style={{ fontWeight: 700, color: '#92400E', marginBottom: 6 }}>Copy it now. It is shown only once.</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <code style={{ flex: 1, wordBreak: 'break-all', fontSize: 12, background: 'white', padding: '6px 8px', borderRadius: 6 }}>{newKey}</code>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => { navigator.clipboard?.writeText(newKey); toast.success('Copied'); }}>Copy</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={createKey}>{st.keySet ? 'Create new print key' : 'Create print key'}</button>
        )}
      </div>
    </form>
  );
}
