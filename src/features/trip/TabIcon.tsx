import type { ComponentChildren } from 'preact';

/** One matching set, drawn on a 24 × 24 grid. The colours are in today.css, by `data-tab`. */
const DRAWN: Record<string, ComponentChildren> = {
  today: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" /></>,
  itinerary: <><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 10h16M8.5 3v4M15.5 3v4" /></>,
  bookings: <><path d="M4 7h16v3.2a1.8 1.8 0 0 0 0 3.6V17H4v-3.2a1.8 1.8 0 0 0 0-3.6z" /><path d="M14.5 7.5v1.6M14.5 11.2v1.6M14.5 14.9v1.6" /></>,
  expenses: <><path d="M5 7.5h13.5A1.5 1.5 0 0 1 20 9v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V6.5A1.5 1.5 0 0 1 5.5 5h11v2.5" /><path d="M20 11.5h-4a2 2 0 0 0 0 4h4" /></>,
  places: <><path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  shopping: <><path d="M5.5 8h13l1 12h-15z" /><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5" /></>,
  packing: <><rect x="4" y="8" width="16" height="12" rx="2.5" /><path d="M9 8V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V8M9 8v12M15 8v12" /></>,
  phrases: <path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-1A1.5 1.5 0 0 1 4 14.5z" />,
  settings: <><path d="M4 8h8M17 8h3M4 16h3M12 16h8" /><circle cx="14.5" cy="8" r="2.3" /><circle cx="9.5" cy="16" r="2.3" /></>,
};

/** A section's icon, in that section's colour. */
export function TabIcon({ tab }: { tab: string }) {
  return (
    <span class="ic" data-tab={tab} aria-hidden="true">
      <svg viewBox="0 0 24 24">{DRAWN[tab]}</svg>
    </span>
  );
}
