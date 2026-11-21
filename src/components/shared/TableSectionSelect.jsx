'use client';

import React, { useEffect, useState } from 'react';
import { TABLE_SECTIONS } from '../../lib/tables';

const KEY = 'srms.tableSection';

// The AC / Non-AC choice for a table screen. Each device remembers its own choice, so a
// captain who works the Non-AC block keeps seeing it after a refresh.
export function useTableSection() {
  const [section, setSection] = useState('ac');
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (TABLE_SECTIONS.some(s => s.value === saved)) setSection(saved);
    } catch { /* storage blocked: start on AC */ }
  }, []);
  const choose = (value) => {
    setSection(value);
    try { window.localStorage.setItem(KEY, value); } catch { /* ignore */ }
  };
  return [section, choose];
}

export default function TableSectionSelect({ value, onChange, counts = {}, style }) {
  return (
    <select
      className="form-select"
      aria-label="Table section"
      value={value}
      onChange={e => onChange(e.target.value)}
      style={{ width: 'auto', minWidth: 150, fontWeight: 700, ...style }}
    >
      {TABLE_SECTIONS.map(s => (
        <option key={s.value} value={s.value}>
          {s.label} tables{counts[s.value] !== undefined ? ` (${counts[s.value]})` : ''}
        </option>
      ))}
    </select>
  );
}
