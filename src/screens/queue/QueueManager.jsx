'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
  ArrowLeft, Armchair, Bell, CircleCheck, ClipboardList, Ellipsis, History, LayoutGrid, Link2,
  ListOrdered, LogOut, Minus, Pencil, Phone, Plus, Receipt, RefreshCw, Repeat, Undo2, UserX, Users, X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSocket } from '@/context/SocketContext';
import { useNavigate } from '@/lib/router';
import { tableLabel } from '@/lib/tables';

// Queue Manager: the host at the door adds waiting guests, calls or WhatsApps them when a
// table frees up, and watches every table live. Mobile / tablet first.

const NOTE_CHIPS = ['Baby Chair', 'Wheelchair', 'Birthday', 'Outdoor Seating', 'AC Section', 'Senior Citizen'];
const STATUS_LABEL = { seated: 'Seated', cancelled: 'Removed', no_show: 'No-show' };
const SEATED_VISIBLE_MS = 5 * 60 * 1000; // seated guests stay on the queue list this long

const errMsg = (err, fallback) => err.response?.data?.message || fallback;
const minutesSince = (iso, now) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
const fmtMins = (m) => (m < 1 ? 'Just now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`);
const waitTone = (m) => (m < 15 ? 'ok' : m < 30 ? 'warn' : 'late');
const fmtPhone = (p) => (p && p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p || '');
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;

const telLink = (phone) => `tel:+91${phone}`;
const waLink = (phone, text) => `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`;

const queuedText = (e, restaurant, ahead) =>
  `Hello ${e.name},\nYou have been added to the waiting list at ${restaurant}.\n\n` +
  `Token: #${e.tokenNumber}\nGuests: ${e.partySize}\n` +
  (ahead > 0 ? `Groups ahead of you: ${ahead}\n` : '') +
  `\nWe will message you here as soon as your table is ready. Thank you for your patience.`;

const tablesLabel = (nums) => (nums || []).map(n => `T${tableLabel(n)}`).join(' + ');

const readyText = (e, restaurant, tableNumbers) =>
  `Hello ${e.name},\nYour table${tableNumbers?.length > 1 ? 's' : ''}${tableNumbers?.length ? ` (${tablesLabel(tableNumbers)})` : ''} at ${restaurant} ${tableNumbers?.length > 1 ? 'are' : 'is'} ready.\n\n` +
  `Please come to the entrance within 10 minutes and show token #${e.tokenNumber}. We look forward to serving you.`;

// ─── Small building blocks ───────────────────────────────────────────────────

function Sheet({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (ev) => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="qm-sheet-backdrop" onClick={onClose}>
      <div className="qm-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="qm-sheet-grip" />
        <div className="qm-sheet-head">
          <h3>{title}</h3>
          <button className="qm-icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="qm-sheet-body">{children}</div>
        {footer && <div className="qm-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

const WhatsAppIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
    <path d="M12.04 2a9.9 9.9 0 0 0-8.5 15l-1.4 5.1 5.2-1.4A9.9 9.9 0 1 0 12.04 2Zm0 18.1c-1.5 0-3-.4-4.2-1.2l-.3-.2-3.1.8.8-3-.2-.3a8.2 8.2 0 1 1 7 3.9Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
  </svg>
);

// Guest count with a small people icon
const Party = ({ n }) => <span className="qm-party"><Users size={14} aria-hidden="true" /> {n}</span>;

// ─── Add / edit guest ────────────────────────────────────────────────────────

function GuestForm({ initial, onSubmit, onClose, saving, title, submitLabel }) {
  const [name, setName] = useState(initial?.name || '');
  const [phone, setPhone] = useState(initial?.phone || '');
  const [partySize, setPartySize] = useState(initial?.partySize || 2);
  const [notes, setNotes] = useState(initial?.notes || '');

  const toggleChip = (chip) => {
    const parts = notes.split(',').map(s => s.trim()).filter(Boolean);
    const next = parts.includes(chip) ? parts.filter(p => p !== chip) : [...parts, chip];
    setNotes(next.join(', '));
  };
  const phoneOk = phone.replace(/\D/g, '').length === 10;
  const canSave = name.trim() && phoneOk && partySize >= 1 && !saving;

  const submit = (e) => {
    e.preventDefault();
    if (canSave) onSubmit({ name: name.trim(), phone: phone.replace(/\D/g, ''), partySize, notes: notes.trim() });
  };

  return (
    <Sheet title={title} onClose={onClose}
      footer={
        <button className="qm-btn qm-btn-primary qm-btn-block" form="qm-guest-form" type="submit" disabled={!canSave}>
          {saving ? 'Saving…' : submitLabel}
        </button>
      }>
      <form id="qm-guest-form" onSubmit={submit} className="qm-form">
        <label className="qm-field">
          <span>Guest Name</span>
          <input className="qm-input" autoFocus autoComplete="off" autoCapitalize="words" placeholder="e.g. Rahul Sharma"
            value={name} onChange={e => setName(e.target.value)} maxLength={60} />
        </label>

        <label className="qm-field">
          <span>Mobile Number</span>
          <div className="qm-phone">
            <span className="qm-phone-cc">+91</span>
            <input className="qm-input" type="tel" inputMode="numeric" autoComplete="off" placeholder="98765 43210"
              value={phone} maxLength={11}
              onChange={e => setPhone(e.target.value.replace(/[^\d ]/g, ''))} />
          </div>
          {phone && !phoneOk && <small className="qm-hint-bad">Please enter a valid 10-digit number</small>}
        </label>

        <div className="qm-field">
          <span>Party Size</span>
          <div className="qm-stepper">
            <button type="button" className="qm-step-btn" aria-label="Fewer guests"
              onClick={() => setPartySize(n => Math.max(1, n - 1))}><Minus size={22} /></button>
            <div className="qm-step-value"><strong>{partySize}</strong><small>{partySize === 1 ? 'guest' : 'guests'}</small></div>
            <button type="button" className="qm-step-btn" aria-label="More guests"
              onClick={() => setPartySize(n => Math.min(50, n + 1))}><Plus size={22} /></button>
          </div>
          <div className="qm-quick-sizes">
            {[1, 2, 3, 4, 5, 6, 8, 10].map(n => (
              <button type="button" key={n} className={`qm-chip ${partySize === n ? 'on' : ''}`} onClick={() => setPartySize(n)}>{n}</button>
            ))}
          </div>
        </div>

        <div className="qm-field">
          <span>Special Requests <em>(optional)</em></span>
          <div className="qm-chips">
            {NOTE_CHIPS.map(chip => (
              <button type="button" key={chip} className={`qm-chip ${notes.includes(chip) ? 'on' : ''}`} onClick={() => toggleChip(chip)}>{chip}</button>
            ))}
          </div>
          <input className="qm-input" placeholder="Additional notes" value={notes} maxLength={200}
            onChange={e => setNotes(e.target.value)} />
        </div>
      </form>
    </Sheet>
  );
}

// ─── Table picker (call a guest / seat a guest) ──────────────────────────────

function TablePicker({ entry, tables, mode, restaurantName, onClose, onConfirm, busy, initialTables }) {
  const [picked, setPicked] = useState(() => initialTables ?? entry.tableNumbers ?? []);
  const [merge, setMerge] = useState(() => (initialTables ?? entry.tableNumbers ?? []).length > 1);
  const mine = entry.tableNumbers || [];
  const pickable = (t) => (t.status === 'available' && !t.mergedInto) || (t.status === 'reserved' && mine.includes(t.tableNumber));
  const sorted = useMemo(() => {
    // Free tables that fit the party first (smallest that fits on top), then the rest
    const score = (t) => (pickable(t) ? (t.capacity >= entry.partySize ? 0 : 1) : 2);
    return [...tables].sort((a, b) => score(a) - score(b) || a.capacity - b.capacity || a.tableNumber - b.tableNumber);
  }, [tables, entry]);

  const seats = picked.reduce((s, n) => s + (tables.find(t => t.tableNumber === n)?.capacity || 0), 0);
  const singleFits = tables.some(t => pickable(t) && t.capacity >= entry.partySize);

  const tap = (n) => {
    if (!merge) { setPicked([n]); return; }
    setPicked(list => (list.includes(n) ? list.filter(x => x !== n) : [...list, n]));
  };
  const toggleMerge = () => {
    if (merge) setPicked(list => list.slice(0, 1)); // back to one table: keep the first pick
    setMerge(!merge);
  };

  const isCall = mode === 'call';
  const label = tablesLabel(picked);
  return (
    <Sheet
      title={isCall ? `Assign Table · ${entry.name}` : `Seat Guest · ${entry.name}`}
      onClose={onClose}
      footer={isCall ? (
        <div className="qm-foot-row">
          <button className="qm-btn qm-btn-ghost" disabled={busy} onClick={() => onConfirm(picked, false)}>Mark as Called</button>
          <a className="qm-btn qm-btn-wa" href={waLink(entry.phone, readyText(entry, restaurantName, picked))}
            target="_blank" rel="noopener noreferrer"
            onClick={() => onConfirm(picked, true)}>
            <WhatsAppIcon /> Notify on WhatsApp
          </a>
        </div>
      ) : (
        <button className="qm-btn qm-btn-primary qm-btn-block" disabled={busy} onClick={() => onConfirm(picked)}>
          {busy ? 'Saving…' : picked.length ? `Seat at ${label}` : 'Seat Without Table'}
        </button>
      )}>
      <p className="qm-muted qm-inline">
        <Users size={14} aria-hidden="true" /> {entry.partySize} {entry.partySize === 1 ? 'guest' : 'guests'} · Token #{entry.tokenNumber} ·{' '}
        {isCall ? 'Select a free table to allocate, or continue without one.' : 'Select the table the guests are seated at.'}
      </p>

      <button type="button" className={`qm-merge ${merge ? 'on' : ''}`} role="switch" aria-checked={merge} onClick={toggleMerge}>
        <span className="qm-merge-text">
          <strong><Link2 size={16} aria-hidden="true" /> Merge Tables</strong>
          <small>{merge ? 'Select two or more tables for one party' : 'Combine tables for a large party'}</small>
        </span>
        <span className="qm-switch" aria-hidden="true"><i /></span>
      </button>

      {!merge && !singleFits && (
        <div className="qm-merge-hint">No single free table seats {entry.partySize}. Enable <b>Merge Tables</b> to combine tables.</div>
      )}

      {merge && (
        <div className={`qm-merge-sum ${picked.length ? (seats >= entry.partySize ? 'ok' : 'short') : ''}`}>
          {picked.length === 0 ? 'Select the tables to combine'
            : <>
                <strong>{label}</strong> · {seats} seats ·{' '}
                {seats >= entry.partySize ? `Sufficient for ${entry.partySize}` : `${entry.partySize - seats} more seats needed`}
              </>}
        </div>
      )}

      <div className="qm-pick-grid">
        {!merge && (
          <button className={`qm-pick ${picked.length === 0 ? 'on' : ''}`} onClick={() => setPicked([])}>
            <strong>—</strong><small>No table</small>
          </button>
        )}
        {sorted.map(t => {
          const can = pickable(t);
          const fits = t.capacity >= entry.partySize;
          const order = picked.indexOf(t.tableNumber);
          return (
            <button key={t._id} disabled={!can}
              className={`qm-pick st-${t.status} ${order >= 0 ? 'on' : ''}`}
              onClick={() => tap(t.tableNumber)}>
              {merge && order >= 0 && <span className="qm-pick-order">{order === 0 ? 'Main' : `+${order}`}</span>}
              <strong>T{tableLabel(t.tableNumber)}</strong>
              <small>{t.capacity} seats</small>
              {can && fits && !merge && <span className="qm-pick-tag">Fits</span>}
              {!can && <span className="qm-pick-tag muted">
                {t.mergedInto ? `Joined T${tableLabel(t.mergedInto)}` : t.billRequested ? 'Bill Requested' : t.status === 'reserved' ? 'Allocated' : 'Occupied'}
              </span>}
            </button>
          );
        })}
      </div>
      {merge && picked.length > 1 && !isCall && (
        <p className="qm-muted sm" style={{ marginTop: 10 }}>
          The order is taken on T{tableLabel(picked[0])} (main table) with a single bill. The other tables remain allocated and are released when the bill for T{tableLabel(picked[0])} is generated.
        </p>
      )}
    </Sheet>
  );
}

// ─── Main screen ─────────────────────────────────────────────────────────────

export default function QueueManager() {
  const { user, restaurant, logout } = useAuth();
  const socket = useSocket();
  const navigate = useNavigate();
  const restaurantName = restaurant?.name || 'our restaurant';

  const [entries, setEntries] = useState([]);
  const [tables, setTables] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('queue');
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState(null);
  const [saving, setSaving] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [added, setAdded] = useState(null);       // success sheet after adding
  const [editing, setEditing] = useState(null);
  const [readding, setReadding] = useState(null); // a guest who left and came back
  const [menuFor, setMenuFor] = useState(null);
  const [picker, setPicker] = useState(null);     // { entry, mode: 'call' | 'seat', tables? }
  const [tableFor, setTableFor] = useState(null); // a free table: who should get it?
  const [showAccount, setShowAccount] = useState(false);

  const loadQueue = useCallback(async () => {
    try {
      const res = await axios.get('/api/waitlist');
      setEntries(res.data);
    } catch (err) {
      toast.error(errMsg(err, 'Could not load the queue'), { id: 'queue-load' });
    }
  }, []);

  const loadTables = useCallback(async () => {
    try {
      const res = await axios.get('/api/tables');
      setTables(res.data);
    } catch {
      toast.error('Could not load tables', { id: 'tables-load' });
    }
  }, []);

  useEffect(() => {
    Promise.all([loadQueue(), loadTables()]).finally(() => setLoading(false));
  }, [loadQueue, loadTables]);

  // Live updates from other tablets, waiters and billing
  useEffect(() => {
    if (!socket) return;
    socket.on('waitlist-updated', loadQueue);
    socket.on('table-updated', loadTables);
    return () => {
      socket.off('waitlist-updated', loadQueue);
      socket.off('table-updated', loadTables);
    };
  }, [socket, loadQueue, loadTables]);

  // Wait timers tick; a gentle refresh covers missed live events (Wi-Fi drops, tablet asleep)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 20000);
    const refresh = setInterval(() => { loadQueue(); loadTables(); }, 45000);
    const onVisible = () => { if (document.visibilityState === 'visible') { setNow(Date.now()); loadQueue(); loadTables(); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(tick); clearInterval(refresh); document.removeEventListener('visibilitychange', onVisible); };
  }, [loadQueue, loadTables]);

  // ── Derived lists ──
  const active = useMemo(() => {
    const list = entries.filter(e => e.status === 'waiting' || e.status === 'called');
    // Called guests on top (they're walking in), then the queue in arrival order
    return list.sort((a, b) => (a.status === 'called' ? 0 : 1) - (b.status === 'called' ? 0 : 1)
      || new Date(a.createdAt) - new Date(b.createdAt));
  }, [entries]);
  const waiting = active.filter(e => e.status === 'waiting');
  // Seated families stay on the list for a few minutes so everyone sees it, then drop off
  const justSeated = entries
    .filter(e => e.status === 'seated' && e.seatedAt && now - new Date(e.seatedAt).getTime() < SEATED_VISIBLE_MS)
    .sort((a, b) => new Date(b.seatedAt) - new Date(a.seatedAt));
  const done = useMemo(() => entries.filter(e => !['waiting', 'called'].includes(e.status))
    .sort((a, b) => new Date(b.closedAt || b.updatedAt) - new Date(a.closedAt || a.updatedAt)), [entries]);

  const guestsWaiting = waiting.reduce((s, e) => s + e.partySize, 0);
  const freeTables = tables.filter(t => t.status === 'available');
  const seatedToday = done.filter(e => e.status === 'seated' && e.seatedAt);
  const avgWait = seatedToday.length
    ? Math.round(seatedToday.reduce((s, e) => s + (new Date(e.seatedAt) - new Date(e.createdAt)), 0) / seatedToday.length / 60000)
    : null;
  const heldBy = useMemo(() => {
    const map = {};
    // Seated families keep their table until the bill; a guest called right now wins
    entries.filter(e => e.status === 'seated').sort((a, b) => new Date(a.seatedAt) - new Date(b.seatedAt))
      .forEach(e => (e.tableNumbers || []).forEach(n => { map[n] = e; }));
    active.forEach(e => { if (e.status === 'called') (e.tableNumbers || []).forEach(n => { map[n] = e; }); });
    return map;
  }, [active, entries]);

  // ── Actions ──
  const addGuest = async (form) => {
    setSaving(true);
    try {
      const res = await axios.post('/api/waitlist', form);
      setEntries(list => [...list, res.data]);
      setShowAdd(false);
      setReadding(null);
      setAdded(res.data);
    } catch (err) {
      toast.error(errMsg(err, 'Could not add the guest'));
    } finally {
      setSaving(false);
    }
  };

  const act = async (entry, action, extra = {}, okMsg) => {
    setBusyId(entry._id);
    try {
      const res = await axios.patch(`/api/waitlist/${entry._id}`, { action, ...extra });
      setEntries(list => list.map(e => (e._id === res.data._id ? res.data : e)));
      if (okMsg) toast.success(okMsg);
      if (action !== 'edit') loadTables();
      return true;
    } catch (err) {
      toast.error(errMsg(err, 'Something went wrong'));
      if (err.response?.status === 409) loadQueue();
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const saveEdit = async (form) => {
    setSaving(true);
    const ok = await act(editing, 'edit', form, 'Guest details updated');
    setSaving(false);
    if (ok) setEditing(null);
  };

  const confirmPicker = async (tableNumbers, viaWhatsApp) => {
    const { entry, mode } = picker;
    if (mode === 'call') {
      const ok = await act(entry, 'call', { tableNumbers }, viaWhatsApp ? null : `${entry.name} marked as called`);
      if (ok) setPicker(null);
    } else {
      const ok = await act(entry, 'seat', { tableNumbers }, `${entry.name} seated${tableNumbers.length ? ` at ${tablesLabel(tableNumbers)}` : ''}`);
      if (ok) setPicker(null);
    }
  };

  const handleLogout = () => {
    logout();
    toast.success('Logged out');
    navigate('/login');
  };

  const isQueueManager = user?.role === 'queue_manager';
  const homePath = user?.role === 'waiter' ? '/waiter/tables' : '/admin/dashboard';

  // ── Render helpers ──
  const renderEntry = (e) => {
    const waited = minutesSince(e.createdAt, now);
    const called = e.status === 'called';
    const position = called ? null : waiting.indexOf(e) + 1;
    const busy = busyId === e._id;
    return (
      <article key={e._id} className={`qm-card ${called ? 'is-called' : ''}`}>
        <div className="qm-card-top">
          <div className="qm-token" aria-label={`Token ${e.tokenNumber}`}>
            <small>TOKEN</small><strong>{e.tokenNumber}</strong>
          </div>
          <div className="qm-card-main">
            <div className="qm-card-name">{e.name}</div>
            <div className="qm-card-meta">
              <Party n={e.partySize} />
              <a className="qm-phone-link" href={telLink(e.phone)}>{fmtPhone(e.phone)}</a>
            </div>
          </div>
          <div className={`qm-wait tone-${waitTone(waited)}`}>
            <strong>{fmtMins(waited)}</strong>
            <small>waiting</small>
          </div>
        </div>

        {e.notes && <div className="qm-notes">{e.notes}</div>}

        <div className="qm-card-status">
          {called ? (
            <span className="qm-pill pill-called">
              <Bell size={13} aria-hidden="true" />
              Called {fmtMins(minutesSince(e.calledAt, now)).toLowerCase()}{e.calledAt && minutesSince(e.calledAt, now) >= 1 ? ' ago' : ''}
              {e.tableNumbers?.length ? ` · ${tablesLabel(e.tableNumbers)}` : ''}
            </span>
          ) : (
            <span className="qm-pill pill-waiting">{position === 1 ? 'Next in line' : `${ordinal(position)} in line`}</span>
          )}
          <span className="qm-since">Since {fmtTime(e.createdAt)}</span>
        </div>

        <div className="qm-actions">
          <a className="qm-act act-call" href={telLink(e.phone)} aria-label={`Call ${e.name}`}>
            <Phone size={16} aria-hidden="true" /> Call
          </a>
          <a className="qm-act act-wa" target="_blank" rel="noopener noreferrer"
            href={waLink(e.phone, called ? readyText(e, restaurantName, e.tableNumbers) : queuedText(e, restaurantName, Math.max(0, position - 1)))}
            aria-label={`WhatsApp ${e.name}`}>
            <WhatsAppIcon /> WhatsApp
          </a>
          {called ? (
            <button className="qm-act act-primary" disabled={busy}
              onClick={() => setPicker({ entry: e, mode: 'seat' })}><Armchair size={16} aria-hidden="true" /> Seat</button>
          ) : (
            <button className="qm-act act-primary" disabled={busy}
              onClick={() => setPicker({ entry: e, mode: 'call' })}><Bell size={16} aria-hidden="true" /> Table Ready</button>
          )}
          <button className="qm-act act-more" aria-label="More actions" onClick={() => setMenuFor(e)}><Ellipsis size={20} /></button>
        </div>
      </article>
    );
  };

  const statusCfg = {
    available: { label: 'Free', cls: 'st-available' },
    occupied: { label: 'Occupied', cls: 'st-occupied' },
    reserved: { label: 'Allocated', cls: 'st-reserved' },
  };

  const renderTables = () => (
    <section className="qm-panel qm-panel-tables" aria-label="Tables">
      <div className="qm-panel-head">
        <h2>Tables <span className="qm-live"><i />Live</span></h2>
        <div className="qm-legend">
          <span><i className="dot st-available" />{freeTables.length} free</span>
          <span><i className="dot st-occupied" />{tables.filter(t => t.status === 'occupied').length} occupied</span>
          <span><i className="dot st-reserved" />{tables.filter(t => t.status === 'reserved').length} allocated</span>
        </div>
      </div>
      {tables.length === 0 ? (
        <div className="qm-empty">
          <div className="qm-empty-ico"><LayoutGrid size={26} /></div>
          <p>No tables have been set up yet. Please ask the admin to add tables.</p>
        </div>
      ) : (
        <div className="qm-table-grid">
          {tables.map(t => {
            const cfg = statusCfg[t.status] || statusCfg.reserved;
            const holder = t.status === 'reserved' && !t.mergedInto ? heldBy[t.tableNumber] : null;
            const clickable = t.status === 'available' && waiting.length > 0;
            return (
              <button key={t._id} className={`qm-table ${cfg.cls} ${t.billRequested ? 'soon' : ''}`}
                disabled={!clickable} onClick={() => setTableFor(t)}
                aria-label={`Table ${tableLabel(t.tableNumber)}, ${cfg.label}`}>
                <div className="qm-table-top">
                  <strong>T{tableLabel(t.tableNumber)}</strong>
                  <span className="qm-table-badge">{cfg.label}</span>
                </div>
                <div className="qm-table-cap">{t.capacity} seats</div>
                {t.status === 'occupied' && t.customerCount > 0 && (
                  <div className="qm-table-info"><Users size={12} aria-hidden="true" /> {t.customerCount} dining</div>
                )}
                {t.billRequested && <div className="qm-table-info soon"><Receipt size={12} aria-hidden="true" /> Bill requested</div>}
                {holder && (
                  <div className="qm-table-info held">
                    {holder.status === 'seated' ? 'Seated' : 'Allocated to'}: #{holder.tokenNumber} {holder.name}
                    {holder.status === 'seated' ? ' · awaiting order' : ''}
                  </div>
                )}
                {t.mergedInto && <div className="qm-table-info held"><Link2 size={12} aria-hidden="true" /> Joined with T{tableLabel(t.mergedInto)}</div>}
                {clickable && <div className="qm-table-cta">Assign to guest</div>}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderQueue = () => (
    <section className="qm-panel qm-panel-queue" aria-label="Waiting list">
      <div className="qm-panel-head">
        <h2>Waiting List</h2>
        <span className="qm-muted">{waiting.length} {waiting.length === 1 ? 'party' : 'parties'} · {guestsWaiting} guests</span>
      </div>
      {active.length === 0 ? (
        <div className="qm-empty">
          <div className="qm-empty-ico"><ListOrdered size={26} /></div>
          <p><strong>No guests waiting</strong><br />Tap <b>Add Guest</b> when a party arrives.</p>
        </div>
      ) : (
        <div className="qm-list">{active.map(renderEntry)}</div>
      )}
      {justSeated.length > 0 && (
        <div className="qm-list qm-seated-list" aria-label="Recently seated">
          {justSeated.map(e => {
            const left = Math.max(1, Math.ceil((SEATED_VISIBLE_MS - (now - new Date(e.seatedAt).getTime())) / 60000));
            return (
              <div key={e._id} className="qm-seated-row">
                <div className="qm-token sm"><strong>{e.tokenNumber}</strong></div>
                <div className="qm-card-main">
                  <div className="qm-card-name">{e.name} <Party n={e.partySize} /></div>
                  <div className="qm-muted sm">Clears from list in {left} min</div>
                </div>
                <span className="qm-pill pill-seated">
                  <CircleCheck size={13} aria-hidden="true" /> Seated{e.tableNumbers?.length ? ` · ${tablesLabel(e.tableNumbers)}` : ''}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderDone = () => (
    <section className="qm-panel" aria-label="History">
      <div className="qm-panel-head">
        <h2>Today’s History</h2>
        <span className="qm-muted">{seatedToday.length} seated{avgWait !== null ? ` · Avg. wait ${fmtMins(avgWait).toLowerCase()}` : ''}</span>
      </div>
      {done.length === 0 ? (
        <div className="qm-empty">
          <div className="qm-empty-ico"><ClipboardList size={26} /></div>
          <p>Seated and removed guests will appear here.</p>
        </div>
      ) : (
        <div className="qm-list">
          {done.map(e => (
            <div key={e._id} className="qm-done-row">
              <div className="qm-token sm"><strong>{e.tokenNumber}</strong></div>
              <div className="qm-card-main">
                <div className="qm-card-name">{e.name} <Party n={e.partySize} /></div>
                <div className="qm-muted sm">
                  {fmtTime(e.createdAt)} – {fmtTime(e.closedAt)}
                  {e.status === 'seated' && e.seatedAt ? ` · Waited ${fmtMins(Math.round((new Date(e.seatedAt) - new Date(e.createdAt)) / 60000)).toLowerCase()}` : ''}
                  {e.tableNumbers?.length && e.status === 'seated' ? ` · ${tablesLabel(e.tableNumbers)}` : ''}
                </div>
              </div>
              <span className={`qm-pill pill-${e.status}`}>{STATUS_LABEL[e.status]}</span>
              {e.status !== 'seated' && (
                // Came back later: a brand-new entry with a new token, at the end of the queue
                <button className="qm-again-btn" aria-label={`Add ${e.name} again with a new token`}
                  onClick={() => setReadding(e)}><Plus size={14} aria-hidden="true" /> Re-add</button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="qm-root" data-tab={tab}>
      <header className="qm-header">
        <div className="qm-brand">
          <small>{restaurant?.name || 'SRMS'}</small>
          <h1>Queue Manager</h1>
        </div>
        <button className="qm-avatar" onClick={() => setShowAccount(true)} aria-label="Account">
          {user?.name?.charAt(0).toUpperCase() || '?'}
        </button>
      </header>

      <div className="qm-stats" role="list">
        <div className="qm-stat" role="listitem"><strong>{waiting.length}</strong><small>Waiting</small></div>
        <div className="qm-stat" role="listitem"><strong>{guestsWaiting}</strong><small>Guests</small></div>
        <div className="qm-stat good" role="listitem"><strong>{freeTables.length}</strong><small>Free Tables</small></div>
        <div className="qm-stat" role="listitem"><strong>{avgWait !== null ? fmtMins(avgWait) : '—'}</strong><small>Avg. Wait</small></div>
      </div>

      <main className="qm-main">
        {loading ? (
          <div className="qm-empty"><div className="spinner" /></div>
        ) : tab === 'done' ? renderDone() : (
          <div className="qm-split">
            {renderQueue()}
            {renderTables()}
          </div>
        )}
      </main>

      <button className="qm-fab" onClick={() => setShowAdd(true)}>
        <Plus size={20} aria-hidden="true" /> Add Guest
      </button>

      <nav className="qm-tabbar" aria-label="Sections">
        <button className={tab === 'queue' ? 'on' : ''} onClick={() => setTab('queue')}>
          <ListOrdered className="ico" size={21} aria-hidden="true" />Queue{waiting.length > 0 && <b className="qm-badge">{waiting.length}</b>}
        </button>
        <button className={tab === 'tables' ? 'on' : ''} onClick={() => setTab('tables')}>
          <LayoutGrid className="ico" size={21} aria-hidden="true" />Tables{freeTables.length > 0 && <b className="qm-badge good">{freeTables.length}</b>}
        </button>
        <button className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>
          <History className="ico" size={21} aria-hidden="true" />History
        </button>
      </nav>

      {/* ── Sheets ── */}
      {showAdd && (
        <GuestForm title="Add Guest" submitLabel="Add to Queue" saving={saving}
          onSubmit={addGuest} onClose={() => setShowAdd(false)} />
      )}

      {readding && (
        <GuestForm title={`Re-add ${readding.name}`} submitLabel="Add with New Token"
          initial={{ name: readding.name, phone: readding.phone, partySize: readding.partySize, notes: readding.notes }}
          saving={saving} onSubmit={addGuest} onClose={() => setReadding(null)} />
      )}

      {editing && (
        <GuestForm title={`Edit Guest · #${editing.tokenNumber}`} submitLabel="Save Changes" initial={editing} saving={saving}
          onSubmit={saveEdit} onClose={() => setEditing(null)} />
      )}

      {added && (
        <Sheet title="Guest Added" onClose={() => setAdded(null)}
          footer={
            <div className="qm-foot-row">
              <button className="qm-btn qm-btn-ghost" onClick={() => setAdded(null)}>Done</button>
              <a className="qm-btn qm-btn-wa" target="_blank" rel="noopener noreferrer"
                href={waLink(added.phone, queuedText(added, restaurantName, Math.max(0, waiting.filter(e => e._id !== added._id).length)))}
                onClick={() => setAdded(null)}>
                <WhatsAppIcon /> Share Token on WhatsApp
              </a>
            </div>
          }>
          <div className="qm-added">
            <div className="qm-added-token"><small>TOKEN</small><strong>#{added.tokenNumber}</strong></div>
            <p className="qm-inline center"><strong>{added.name}</strong> · <Party n={added.partySize} /> · {fmtPhone(added.phone)}</p>
            <p className="qm-muted">
              {Math.max(0, waiting.filter(e => e._id !== added._id).length) === 0
                ? 'This party is next in line.'
                : `${waiting.filter(e => e._id !== added._id).length} parties ahead.`}
            </p>
          </div>
        </Sheet>
      )}

      {menuFor && (
        <Sheet title={`#${menuFor.tokenNumber} · ${menuFor.name}`} onClose={() => setMenuFor(null)}>
          <div className="qm-menu">
            <button onClick={() => { setEditing(menuFor); setMenuFor(null); }}><Pencil size={18} aria-hidden="true" /> Edit Details</button>
            {menuFor.status === 'called' && (
              <button onClick={() => { setPicker({ entry: menuFor, mode: 'call' }); setMenuFor(null); }}><Repeat size={18} aria-hidden="true" /> Change Table</button>
            )}
            {menuFor.status === 'waiting' && (
              <button onClick={() => { setPicker({ entry: menuFor, mode: 'seat' }); setMenuFor(null); }}><Armchair size={18} aria-hidden="true" /> Seat Now</button>
            )}
            {menuFor.status === 'called' && (
              <button onClick={() => { act(menuFor, 'requeue', {}, 'Returned to the queue'); setMenuFor(null); }}><Undo2 size={18} aria-hidden="true" /> Return to Queue</button>
            )}
            <button className="danger" onClick={() => { act(menuFor, 'cancel', {}, 'Removed from the queue'); setMenuFor(null); }}>
              <UserX size={18} aria-hidden="true" /> Remove from Queue
            </button>
          </div>
        </Sheet>
      )}

      {picker && (
        <TablePicker entry={picker.entry} mode={picker.mode} tables={tables} restaurantName={restaurantName}
          initialTables={picker.tables} busy={busyId === picker.entry._id}
          onClose={() => setPicker(null)} onConfirm={confirmPicker} />
      )}

      {tableFor && (
        <Sheet title={`Assign T${tableLabel(tableFor.tableNumber)}`} onClose={() => setTableFor(null)}>
          <p className="qm-muted">{tableFor.capacity} seats · Parties are listed in queue order.</p>
          <div className="qm-menu">
            {waiting.map((e, i) => {
              const fits = e.partySize <= tableFor.capacity;
              return (
                <button key={e._id} className={fits ? '' : 'dim'}
                  onClick={() => { setPicker({ entry: e, mode: 'call', tables: [tableFor.tableNumber] }); setTableFor(null); }}>
                  <span className="qm-token sm"><strong>{e.tokenNumber}</strong></span>
                  <span className="grow">{e.name} · <Party n={e.partySize} /><small> · {ordinal(i + 1)} in line</small></span>
                  {fits ? <span className="qm-pick-tag">Fits</span> : <span className="qm-pick-tag muted">Too large</span>}
                </button>
              );
            })}
          </div>
        </Sheet>
      )}

      {showAccount && (
        <Sheet title={user?.name || 'Account'} onClose={() => setShowAccount(false)}>
          <p className="qm-muted">{user?.email} · {user?.role === 'queue_manager' ? 'Queue Manager' : user?.role}</p>
          <div className="qm-menu">
            <button onClick={() => { setShowAccount(false); loadQueue(); loadTables(); }}><RefreshCw size={18} aria-hidden="true" /> Refresh</button>
            {!isQueueManager && (
              <button onClick={() => navigate(homePath)}>
                <ArrowLeft size={18} aria-hidden="true" /> Back to {user?.role === 'waiter' ? 'Waiter' : 'Admin'} Panel
              </button>
            )}
            <button className="danger" onClick={handleLogout}><LogOut size={18} aria-hidden="true" /> Log Out</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
