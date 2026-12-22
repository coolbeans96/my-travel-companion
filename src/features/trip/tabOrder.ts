import { useEffect, useState } from 'preact/hooks';
import { TABS } from '../../router';

/** On phones the first BAR_SIZE tabs sit in the bottom bar; the rest are under More. */
export const BAR_SIZE = 4;
const KEY = 'tc.tabOrder';
const ALL = TABS.map(([id]) => id as string);
const DEFAULT = ['today', 'itinerary', 'bookings', 'expenses', ...ALL.filter((id) => !['today', 'itinerary', 'bookings', 'expenses'].includes(id))];

/** This phone's tab order (every tab once), from what was saved, or the default. */
export function tabOrder(saved: string | null = read()): string[] {
  let list: unknown = null;
  try { list = saved ? JSON.parse(saved) : null; } catch { /* use the default */ }
  if (!Array.isArray(list)) return DEFAULT;
  const kept = [...new Set(list.filter((id): id is string => typeof id === 'string' && ALL.includes(id)))];
  return [...kept, ...DEFAULT.filter((id) => !kept.includes(id))];
}

function read(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export function saveTabOrder(order: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(order)); } catch { /* private mode: not kept */ }
  dispatchEvent(new Event('tc-taborder'));
}

export function useTabOrder(): string[] {
  const [order, setOrder] = useState(tabOrder);
  useEffect(() => {
    const on = () => setOrder(tabOrder());
    addEventListener('tc-taborder', on);
    return () => removeEventListener('tc-taborder', on);
  }, []);
  return order;
}

/** A tab's short name on the phone bar. */
export const tabLabel = (id: string) => (id === 'itinerary' ? 'Plan' : id === 'settings' ? 'Settings' : TABS.find(([t]) => t === id)?.[1] ?? id);
