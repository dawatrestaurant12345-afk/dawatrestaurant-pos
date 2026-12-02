// Dish search on the captain's order screen and the parcel (takeaway) screen:
// type part of the dish name ("seekh") OR its item code ("035", ".01").
// A code matches from its start, so "03" finds 030–039 and "035" finds exactly 035.

export function matchesDishSearch(item, search) {
  const q = String(search || '').trim().toLowerCase();
  if (!q) return true;
  if (String(item?.name || '').toLowerCase().includes(q)) return true;
  const code = String(item?.code || '').toLowerCase();
  return Boolean(code) && code.startsWith(q.replace(/^#/, ''));
}

// Same list, with dishes whose code is exactly the search first (typing "035" puts 035 on top).
export function sortByCodeMatch(items, search) {
  const q = String(search || '').trim().toLowerCase().replace(/^#/, '');
  if (!q) return items;
  const exact = (i) => (String(i?.code || '').toLowerCase() === q ? 0 : 1);
  return [...items].sort((a, b) => exact(a) - exact(b));
}
