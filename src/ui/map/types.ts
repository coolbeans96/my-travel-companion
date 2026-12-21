export type MapPointKind = 'stop' | 'place' | 'base' | 'booking';

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  kind: MapPointKind;
  title: string;
  subtitle?: string;
  /** Short text on the marker: a stop number or day number. */
  badge?: string;
  /** CSS colour for the marker. */
  color?: string;
  dim?: boolean;
  draggable?: boolean;
  links?: { label: string; href: string }[];
}

/** Google Maps directions to a point (navigation stays in Google Maps). */
export const directionsTo = (lat: number, lng: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
export const openAt = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
