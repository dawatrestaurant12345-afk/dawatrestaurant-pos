'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { useSocket } from '../../context/SocketContext';
import OrderModal from './OrderModal';
import { ArmchairIcon, XIcon } from 'lucide-react';
import TableSectionSelect, { useTableSection } from '../../components/shared/TableSectionSelect';
import MergeTablesModal from '../../components/shared/MergeTablesModal';
import { TABLE_SECTIONS, sectionLabel, tableLabel } from '../../lib/tables';

export default function WaiterTables() {
  const [tables, setTables] = useState([]);
  const [selectedTable, setSelectedTable] = useState(null);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [pendingTable, setPendingTable] = useState(null);
  const [customerCount, setCustomerCount] = useState(2);
  const [loading, setLoading] = useState(true);
  const [heldFor, setHeldFor] = useState({}); // table number -> queue guest it is held for
  const [section, setSection] = useTableSection();
  const [showMerge, setShowMerge] = useState(false);
  const socket = useSocket();

  const load = async () => {
    try {
      const res = await axios.get('/api/tables');
      setTables(res.data);
    } catch {
      toast.error('Could not load tables');
    } finally {
      setLoading(false);
    }
  };

  // Tables the host at the door is holding for called queue guests
  const loadQueue = async () => {
    try {
      const res = await axios.get('/api/waitlist');
      // Seated families keep their (reserved) table until the order and bill; a guest called
      // for a table right now wins over an older seated one
      const map = {};
      const byTime = (k) => (a, b) => new Date(a[k]) - new Date(b[k]);
      res.data.filter(e => e.status === 'seated').sort(byTime('seatedAt'))
        .forEach(e => (e.tableNumbers || []).forEach(n => { map[n] = e; }));
      res.data.filter(e => e.status === 'called')
        .forEach(e => (e.tableNumbers || []).forEach(n => { map[n] = e; }));
      setHeldFor(map);
    } catch {
      // The queue is optional here: the tables still work without it
    }
  };

  useEffect(() => { load(); loadQueue(); }, []);

  useEffect(() => {
    if (!socket) return;
    socket.on('table-updated', load);
    socket.on('waitlist-updated', loadQueue);
    return () => {
      socket.off('table-updated', load);
      socket.off('waitlist-updated', loadQueue);
    };
  }, [socket]);

  // Tables merged into a main table: { main table number: [joined table numbers] }
  const joinedOf = (mainNo) => tables.filter(x => x.mergedInto === mainNo).map(x => x.tableNumber);

  const handleTableClick = (clicked) => {
    // A merged table orders on the main table's shared order (one bill); its dishes are
    // marked for this table so the kitchen knows where to serve them.
    const main = clicked.mergedInto ? tables.find(x => x.tableNumber === clicked.mergedInto) : clicked;
    if (!main) return;
    const table = { ...main, joined: joinedOf(main.tableNumber), ...(clicked.mergedInto ? { forTable: clicked.tableNumber } : {}) };
    if (table.status === 'occupied') {
      setSelectedTable(table);
      setShowOrderModal(true);
    } else if (table.status === 'available' || table.status === 'reserved') {
      // A reserved table: the guests it was held for have arrived
      const guest = table.status === 'reserved' && !clicked.mergedInto ? heldFor[table.tableNumber] || null : null;
      setPendingTable({ ...table, guest });
      setCustomerCount(guest?.partySize || 2);
      setShowCustomerModal(true);
    }
  };

  const startOrder = () => {
    const guest = pendingTable.guest;
    setSelectedTable({
      ...pendingTable,
      customerCount,
      ...(guest ? { guestName: guest.name, guestPhone: guest.phone } : {}),
    });
    setShowCustomerModal(false);
    setShowOrderModal(true);
  };

  // Only the chosen block (AC / Non-AC) is shown
  const counts = Object.fromEntries(TABLE_SECTIONS.map(x => [x.value, tables.filter(t => (t.section || 'ac') === x.value).length]));
  const shown = tables.filter(t => (t.section || 'ac') === section);
  const available = shown.filter(t => t.status === 'available').length;
  const occupied  = shown.filter(t => t.status === 'occupied').length;
  const reserved  = shown.filter(t => t.status === 'reserved').length;

  const statusConfig = {
    available: { label: 'Free',     color: '#276749', bg: '#f0fff4', border: '#68d391', dot: '#38a169', cta: 'Tap to order' },
    occupied:  { label: 'Occupied', color: '#c05621', bg: '#fff3ee', border: '#F6AD55', dot: '#FF6B35', cta: 'Add items'    },
    reserved:  { label: 'Allocated', color: '#744210', bg: '#fffff0', border: '#FBD38D', dot: '#ED8936', cta: 'Seat & order' },
  };

  return (
    <div>
      {/* ── Header ── */}
      <div className="page-header">
        <h1>Tables</h1>
        <div className="flex-gap">
          <TableSectionSelect value={section} onChange={setSection} counts={counts} />
          <button className="btn btn-ghost" onClick={() => setShowMerge(true)}>Merge Tables</button>
        </div>
        <div className="wt-legend">
          <span className="wt-legend-dot" style={{ background: '#38a169' }} />
          <span>{available} Free</span>
          <span className="wt-legend-dot" style={{ background: '#FF6B35', marginLeft: 10 }} />
          <span>{occupied} Busy</span>
          {reserved > 0 && (
            <>
              <span className="wt-legend-dot" style={{ background: '#ED8936', marginLeft: 10 }} />
              <span>{reserved} Allocated</span>
            </>
          )}
        </div>
      </div>

      <div className="page-body">
        {/* ── Hint bar ── */}
        <div className="wt-hint">
          Tap a <strong style={{ color: '#276749' }}>green</strong> table to start an order &nbsp;·&nbsp;
          tap an <strong style={{ color: '#c05621' }}>orange</strong> table to add items
        </div>

        {/* ── Loading ── */}
        {loading ? (
          <div className="loading-center"><div className="spinner" /></div>
        ) : shown.length === 0 ? (
          <div className="empty-state card">
            <div className="icon"><ArmchairIcon size={40} strokeWidth={1.5} /></div>
            <p>{tables.length === 0 ? 'No tables yet. Ask your admin to add tables.' : `No ${sectionLabel(section)} tables.`}</p>
          </div>
        ) : (
          <div className="wt-grid">
            {shown.map(t => {
              // A merged table shows its main table's state and orders on that table's order
              const mainOf = t.mergedInto ? tables.find(x => x.tableNumber === t.mergedInto) : null;
              const shownStatus = mainOf ? (mainOf.status === 'occupied' ? 'occupied' : 'reserved') : t.status;
              const cfg = statusConfig[shownStatus] || statusConfig.reserved;
              const clickable = !t.mergedInto || Boolean(mainOf);
              // Only a reserved table is waiting for its queue guest's order
              const guest = t.status === 'reserved' && !t.mergedInto ? heldFor[t.tableNumber] : null;
              return (
                <button
                  key={t._id}
                  className="wt-card"
                  style={{
                    background: cfg.bg,
                    borderColor: cfg.border,
                    cursor: clickable ? 'pointer' : 'not-allowed',
                    opacity: 1,
                  }}
                  onClick={() => clickable && handleTableClick(t)}
                  disabled={!clickable}
                  aria-label={`Table ${tableLabel(t.tableNumber)}, ${t.status}`}
                >
                  <div className="wt-card-label">TABLE</div>
                  <div className="wt-card-number">T{tableLabel(t.tableNumber)}</div>

                  <div className="wt-card-status">
                    <span className="wt-card-dot" style={{ background: cfg.dot }} />
                    <span style={{ color: cfg.color, fontWeight: 700, fontSize: 12 }}>{cfg.label}</span>
                  </div>

                  <div className="wt-card-cap">
                    {t.capacity} seats
                  </div>

                  {t.status === 'occupied' && t.customerCount > 0 && (
                    <div className="wt-card-guests">{t.customerCount} guests</div>
                  )}

                  {guest && (
                    <div className="wt-card-guests" style={{ background: '#FEEBC8', color: '#9C4221', fontWeight: 800 }}>
                      {guest.status === 'seated' ? 'Seated' : 'Allocated to'}: #{guest.tokenNumber} {guest.name} ({guest.partySize})
                    </div>
                  )}

                  {!t.mergedInto && tables.some(x => x.mergedInto === t.tableNumber) && (
                    <div className="wt-card-guests" style={{ background: '#FEFCBF', color: '#744210', fontWeight: 800 }}>
                      + {tables.filter(x => x.mergedInto === t.tableNumber).map(x => `T${tableLabel(x.tableNumber)}`).join(', ')}
                    </div>
                  )}

                  {t.mergedInto && (
                    <div className="wt-card-guests" style={{ background: '#FEFCBF', color: '#744210', fontWeight: 800 }}>Joined with T{tableLabel(t.mergedInto)}</div>
                  )}

                  {t.billRequested && (
                    <div className="wt-card-guests" style={{ background: '#FEEBC8', color: '#9C4221', fontWeight: 800 }}>Bill requested</div>
                  )}

                  {cfg.cta && clickable && (
                    <div className="wt-card-cta" style={{ color: cfg.color }}>
                      {cfg.cta}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Customer count modal ── */}
      {showCustomerModal && pendingTable && (
        <div className="modal-overlay" onClick={() => setShowCustomerModal(false)}>
          <div className="modal wt-guest-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Table T{tableLabel(pendingTable.forTable || pendingTable.tableNumber)}{pendingTable.joined?.length ? ` (merged: T${[pendingTable.tableNumber, ...pendingTable.joined].map(tableLabel).join(' + T')})` : ''}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowCustomerModal(false)}><XIcon size={16} /></button>
            </div>
            <div className="modal-body">
              {pendingTable.guest && (
                <div className="wt-hint" style={{ marginBottom: 12 }}>
                  Queue guest <strong>#{pendingTable.guest.tokenNumber} {pendingTable.guest.name}</strong> ({pendingTable.guest.partySize} guests)
                  {pendingTable.guest.tableNumbers?.length > 1 ? ` at ${pendingTable.guest.tableNumbers.map(n => `T${tableLabel(n)}`).join(' + ')}` : ''}.
                  {pendingTable.guest.status === 'called' ? ' Starting the order marks them as seated.' : ''}
                </div>
              )}
              <p className="text-sm text-muted" style={{ marginBottom: 20 }}>How many guests are seated?</p>
              <div className="wt-guest-picker">
                <button
                  className="wt-guest-btn"
                  onClick={() => setCustomerCount(c => Math.max(1, c - 1))}
                  aria-label="Decrease"
                >−</button>
                <div className="wt-guest-count">
                  <span className="wt-guest-num">{customerCount}</span>
                  <span className="wt-guest-sub">guests</span>
                </div>
                <button
                  className="wt-guest-btn"
                  onClick={() => setCustomerCount(c => Math.min(Math.max(pendingTable.capacity, pendingTable.guest?.partySize || 0), c + 1))}
                  aria-label="Increase"
                >+</button>
              </div>
              <p className="text-sm text-muted text-center" style={{ marginTop: 8 }}>
                Max capacity: {pendingTable.capacity}
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setShowCustomerModal(false)}>Cancel</button>
              <button className="btn btn-primary btn-lg" style={{ flex: 1 }} onClick={startOrder}>
                Start Order
              </button>
            </div>
          </div>
        </div>
      )}

      {showMerge && (
        <MergeTablesModal tables={tables} onClose={() => setShowMerge(false)} onDone={() => { setShowMerge(false); load(); }} />
      )}

      {/* ── Order modal ── */}
      {showOrderModal && selectedTable && (
        <OrderModal
          table={selectedTable}
          onClose={() => { setShowOrderModal(false); setSelectedTable(null); }}
          onSuccess={() => { setShowOrderModal(false); setSelectedTable(null); load(); }}
        />
      )}
    </div>
  );
}