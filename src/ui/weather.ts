import { useEffect, useState } from 'preact/hooks';

/*
 * Forecasts from Open-Meteo (free, no account). Only rough coordinates are
 * sent (2 decimals, about 1 km). The last forecast is kept on the device
 * so it still shows offline.
 */

export interface DayWeather {
  date: string;
  code: number;
  max: number;
  min: number;
  rain: number | null;
}
export interface HourWeather {
  /** Local time at the place, "2027-05-13T09:00". */
  time: string;
  temp: number;
  code: number;
  rain: number | null;
}
export interface Forecast {
  fetchedAt: number;
  /** `time` is the place's local time, "2027-05-13T09:15". */
  now: { temp: number; code: number; time?: string } | null;
  days: DayWeather[];
  hours: HourWeather[];
}

/** Open-Meteo's longest free forecast. */
export const FORECAST_DAYS = 16;
const KEY = 'tc.wxh.';
const FRESH_MS = 60 * 60 * 1000;

// Forget forecasts saved by earlier versions (no hourly data).
try {
  for (const k of Object.keys(localStorage)) if (k.startsWith('tc.wx.') || k.startsWith('tc.wx16.')) localStorage.removeItem(k);
} catch {
  // Storage not available: nothing to clean.
}

const WMO: [number[], string, string][] = [
  [[0], '☀️', 'Clear'],
  [[1], '🌤️', 'Mostly clear'],
  [[2], '⛅', 'Partly cloudy'],
  [[3], '☁️', 'Cloudy'],
  [[45, 48], '🌫️', 'Fog'],
  [[51, 53, 55, 56, 57], '🌦️', 'Drizzle'],
  [[61, 63, 80, 81], '🌧️', 'Rain'],
  [[65, 82], '🌧️', 'Heavy rain'],
  [[66, 67], '🌧️', 'Freezing rain'],
  [[71, 73, 77, 85], '🌨️', 'Snow'],
  [[75, 86], '❄️', 'Heavy snow'],
  [[95, 96, 99], '⛈️', 'Thunderstorms'],
];
export function weatherLabel(code: number): { icon: string; text: string } {
  const m = WMO.find(([codes]) => codes.includes(code));
  return m ? { icon: m[1], text: m[2] } : { icon: '🌡️', text: 'Weather' };
}

/** Night-time codes 0–2 read better as a moon. */
export function hourIcon(code: number, time: string): string {
  const hr = Number(time.slice(11, 13));
  const night = hr < 6 || hr >= 20;
  if (night && code === 0) return '🌙';
  if (night && (code === 1 || code === 2)) return '☁️';
  return weatherLabel(code).icon;
}

/**
 * Hours of one date. For today, from the current hour at the place (moved on
 * by the time since the forecast was fetched), so it's right even if the
 * phone is still on home time.
 */
export function hoursFor(f: Forecast | null, date: string, today = false, now = Date.now()): HourWeather[] {
  let from = 0;
  if (today) {
    const t = f?.now?.time;
    if (t && t.startsWith(date)) {
      const placeMin = Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16)) + Math.max(0, (now - f!.fetchedAt) / 60000);
      from = Math.floor(placeMin / 60);
    } else from = new Date(now).getHours();
  }
  return (f?.hours ?? []).filter((h) => h.time.startsWith(date) && Number(h.time.slice(11, 13)) >= from);
}

const isTemp = (n: unknown) => typeof n === 'number' && Number.isFinite(n);

/**
 * Leaves out days and hours without temperatures: the last day of the
 * forecast can come back empty. (An empty one is saved on the phone as null,
 * which would show as 0°.)
 */
export function withTemps(f: Forecast): Forecast {
  return {
    ...f,
    days: (f.days ?? []).filter((d) => isTemp(d.max) && isTemp(d.min)),
    hours: (f.hours ?? []).filter((h) => isTemp(h.temp)),
  };
}

/** Turn Open-Meteo's response into our shape. Exported for tests. */
export function parseForecast(j: unknown, now = Date.now()): Forecast | null {
  const o = j as {
    current?: { temperature_2m?: number; weather_code?: number; time?: string };
    daily?: { time?: string[]; weather_code?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_probability_max?: (number | null)[] };
    hourly?: { time?: string[]; temperature_2m?: number[]; weather_code?: number[]; precipitation_probability?: (number | null)[] };
  };
  const d = o?.daily;
  if (!d?.time?.length) return null;
  const h = o.hourly;
  return withTemps({
    hours: (h?.time ?? []).map((time, i) => ({
      time,
      temp: h?.temperature_2m?.[i] ?? NaN,
      code: h?.weather_code?.[i] ?? -1,
      rain: h?.precipitation_probability?.[i] ?? null,
    })),
    fetchedAt: now,
    now:
      typeof o.current?.temperature_2m === 'number'
        ? { temp: o.current.temperature_2m, code: o.current.weather_code ?? -1, ...(o.current.time ? { time: o.current.time } : {}) }
        : null,
    days: d.time.map((date, i) => ({
      date,
      code: d.weather_code?.[i] ?? -1,
      max: d.temperature_2m_max?.[i] ?? NaN,
      min: d.temperature_2m_min?.[i] ?? NaN,
      rain: d.precipitation_probability_max?.[i] ?? null,
    })),
  });
}

async function fetchForecast(lat: number, lng: number): Promise<Forecast | null> {
  const p = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lng.toFixed(2),
    current: 'temperature_2m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    hourly: 'temperature_2m,weather_code,precipitation_probability',
    timezone: 'auto',
    forecast_days: String(FORECAST_DAYS),
  });
  const res = await fetch('https://api.open-meteo.com/v1/forecast?' + p.toString());
  if (!res.ok) throw new Error('Weather ' + res.status);
  return parseForecast(await res.json());
}

/** Forecast for a place: the saved one at once, refreshed when online and older than an hour. */
export function useForecast(pos: { lat: number; lng: number } | undefined): { data: Forecast | null; failed: boolean } {
  const key = pos ? KEY + pos.lat.toFixed(2) + ',' + pos.lng.toFixed(2) : '';
  const read = (): Forecast | null => {
    if (!key) return null;
    try {
      const saved: Forecast | null = JSON.parse(localStorage.getItem(key) ?? 'null');
      return saved && withTemps(saved);
    } catch {
      return null;
    }
  };
  const [data, setData] = useState<Forecast | null>(read);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setData(read());
    setFailed(false);
    if (!pos) return;
    const cached = read();
    const age = cached ? Date.now() - cached.fetchedAt : Infinity;
    // A negative age means the phone's clock was changed: refresh.
    if (age >= 0 && age < FRESH_MS) return;
    if (!navigator.onLine) return;
    let gone = false;
    fetchForecast(pos.lat, pos.lng)
      .then((f) => {
        if (gone || !f) return;
        try {
          localStorage.setItem(key, JSON.stringify(f));
        } catch {
          // Storage full: show it anyway.
        }
        setData(f);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [key]);

  return { data, failed };
}
