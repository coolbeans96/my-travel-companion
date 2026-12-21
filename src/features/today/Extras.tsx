import { useState } from 'preact/hooks';
import type { Booking, Day, Trip } from '../../model/schema';
import { tripHref } from '../../router';
import { convert, fmtMoney } from '../../logic/expenses';
import { kindIcon } from '../../logic/bookings';
import { parseAmount } from '../expenses/ExpenseEditor';
import { dayCentre } from '../itinerary/locate';
import { FORECAST_DAYS, hourIcon, hoursFor, useForecast, weatherLabel, type DayWeather, type Forecast } from '../../ui/weather';
import { daysBetween, fmtDate, localToday } from '../../model/util';
import { toast } from '../../ui/dialogs';
import type { DayView } from '../../logic/dayswap';
import { BookingCard } from '../bookings/Bookings';
import { go } from '../../router';

const ext = { target: '_blank', rel: 'noopener' } as const;

/** Quick money conversion with the trip's cash rates (works offline). */
export function Converter({ trip }: { trip: Trip }) {
  const base = trip.baseCurrency;
  const foreign = trip.currencies.filter((c) => c !== base);
  const withRate = foreign.filter((c) => (trip.rates[c]?.cash ?? 0) > 0 && trip.rates[c].base === base);
  const [cur, setCur] = useState(withRate[0] ?? foreign[0] ?? '');
  const [toHome, setToHome] = useState(true);
  const [text, setText] = useState('');
  if (!foreign.length) return null;

  const rate = trip.rates[cur]?.base === base ? trip.rates[cur]?.cash ?? 0 : 0;
  const amount = parseAmount(text);
  const from = toHome ? cur : base;
  const to = toHome ? base : cur;
  const out = !rate || !(amount > 0) ? null : toHome ? convert(amount, rate, base) : convert(amount, 1 / rate, cur);

  return (
    <div class="box">
      <h3>Quick convert</h3>
      <div class="conv-row">
        <label class="sr-only" for="cv-amt">Amount in {from}</label>
        <input id="cv-amt" type="text" inputMode="decimal" placeholder={`Amount in ${from}`} value={text} onInput={(e) => setText(e.currentTarget.value)} />
        {foreign.length > 1 ? (
          <select aria-label="Currency" value={cur} onChange={(e) => setCur(e.currentTarget.value)}>
            {foreign.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        ) : null}
        <button type="button" class="btn" onClick={() => setToHome(!toHome)} aria-label={`Switch to ${to} to ${from}`}>
          {from} → {to} ⇄
        </button>
      </div>
      {!rate ? (
        <p class="hint">
          Add a cash rate for {cur} in <a href={tripHref(trip.id, 'expenses')}>Expenses → Cash exchange rates</a> to convert.
        </p>
      ) : (
        <>
          <p class="conv-out" aria-live="polite">{out === null ? ' ' : `${fmtMoney(amount, from)} = ${fmtMoney(out, to)}`}</p>
          <p class="hint">Cash rate: 1 {base} = {rate} {cur}</p>
        </>
      )}
    </div>
  );
}

/**
 * The day's weather as a slim bar (above the map). Shows "now" only for
 * today; other days within the 16-day forecast show their high/low.
 */
export function WeatherBox({ trip, day, date }: { trip: Trip; day: Day; date: string }) {
  const today = localToday();
  const ahead = daysBetween(today, date);
  const inRange = ahead >= 0 && ahead < FORECAST_DAYS;
  const pos = inRange ? dayCentre(trip, day) : undefined;
  const { data } = useForecast(pos);
  const [open, setOpen] = useState(false);
  const d = data?.days.find((x) => x.date === date);
  if (!pos || !d) return null; // too far ahead, in the past, no location, or nothing saved yet
  const isToday = ahead === 0 && !!data?.now;
  const w = weatherLabel(isToday ? data!.now!.code : d.code);
  const age = data ? Math.round((Date.now() - data.fetchedAt) / 60000) : 0;
  const id = 'wxh-' + day.id;
  return (
    <div class="wxwrap">
      <button type="button" class="wxbar" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span class="ic" aria-hidden="true">{w.icon}</span>
        <span class="t">
          {isToday && <b>{Math.round(data!.now!.temp)}° </b>}
          {w.text}
          <small>
            {dayLine(d)}
            {day.base ? ` · ${day.base}` : ''}
            {age > 90 ? ` · updated ${age < 1440 ? `${Math.round(age / 60)} h` : `${Math.round(age / 1440)} days`} ago` : ''}
          </small>
        </span>
        <span class="more" aria-hidden="true">{open ? '▴' : 'Hourly ▾'}</span>
      </button>
      {open && <Hourly id={id} f={data} date={date} isToday={ahead === 0} />}
    </div>
  );
}

/** A sideways-scrolling strip of hours: time, icon, temperature, rain chance. */
export function Hourly({ id, f, date, isToday }: { id?: string; f: Forecast | null; date: string; isToday: boolean }) {
  const hrs = hoursFor(f, date, isToday);
  if (!hrs.length) return <p class="hint" id={id}>No hourly forecast for this day yet.</p>;
  return (
    <ol class="wxhours" id={id} aria-label="Hourly forecast">
      {hrs.map((h, i) => (
        <li key={h.time}>
          <span class="hr">{isToday && i === 0 ? 'Now' : h.time.slice(11, 16)}</span>
          <span class="ic" aria-hidden="true">{hourIcon(h.code, h.time)}</span>
          <b>{Math.round(h.temp)}°</b>
          <span class="rn">{h.rain !== null && h.rain >= 10 ? `💧${h.rain}%` : ''}</span>
          <span class="sr-only">{weatherLabel(h.code).text}</span>
        </li>
      ))}
    </ol>
  );
}

/** Trip overview: one small cell per trip day that has a forecast; tap a day for its hours. */
export function TripWeather({ trip, views }: { trip: Trip; views: DayView[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const today = localToday();
  // A swapped day's plan (and so its place) shows on the date it moved to.
  const days = views
    .map((v) => ({ day: { ...v.content, date: v.date }, i: v.slot, ahead: daysBetween(today, v.date) }))
    .filter((x) => x.ahead >= 0 && x.ahead < FORECAST_DAYS);
  const start = daysBetween(today, trip.startDate);
  if (!days.length) {
    if (start < FORECAST_DAYS) return null; // trip is over
    return <p class="hint wxsoon">🌤️ Weather for each day appears here {start - FORECAST_DAYS + 1 === 1 ? 'tomorrow' : `in ${start - FORECAST_DAYS + 1} days`} (16 days before each day).</p>;
  }
  return (
    <div class="tripwx">
      <ol class="wxdays" aria-label="Weather by day">
        {days.map((x) => (
          <WxDayCell key={x.i} trip={trip} day={x.day} n={x.i + 1} selected={sel === x.i} onPick={() => setSel(sel === x.i ? null : x.i)} />
        ))}
      </ol>
      {sel !== null && days.some((x) => x.i === sel) && <WxDayHours trip={trip} day={days.find((x) => x.i === sel)!.day} />}
    </div>
  );
}

function WxDayCell({ trip, day, n, selected, onPick }: { trip: Trip; day: Day; n: number; selected: boolean; onPick: () => void }) {
  const { data } = useForecast(dayCentre(trip, day));
  const d = data?.days.find((x) => x.date === day.date);
  const w = d ? weatherLabel(d.code) : null;
  return (
    <li>
      <button type="button" class={selected ? 'on' : ''} aria-pressed={selected} onClick={onPick} disabled={!d} aria-label={`Day ${n}${w ? `: ${w.text}, ${Math.round(d!.max)}° / ${Math.round(d!.min)}°` : ': no forecast yet'}`}>
        <span class="dn">Day {n}</span>
        <span class="ic" aria-hidden="true">{w?.icon ?? '·'}</span>
        <span class="tt">{d ? `${Math.round(d.max)}° / ${Math.round(d.min)}°` : '—'}</span>
      </button>
    </li>
  );
}

function WxDayHours({ trip, day }: { trip: Trip; day: Day }) {
  const { data } = useForecast(dayCentre(trip, day));
  const d = data?.days.find((x) => x.date === day.date);
  return (
    <div class="wxdetail">
      <p>
        <b>{fmtDate(day.date)}</b>
        {day.base ? ` · ${day.base}` : ''}
        {d ? ` · ${weatherLabel(d.code).text}, ${dayLine(d)}` : ''}
      </p>
      <Hourly f={data} date={day.date} isToday={day.date === localToday()} />
    </div>
  );
}

export function dayLine(d: DayWeather): string {
  const parts = [`${Math.round(d.max)}° / ${Math.round(d.min)}°`];
  if (d.rain !== null) parts.push(`${d.rain}% chance of rain`);
  return parts.join(' · ');
}

/** Tomorrow's forecast in one line, from the same saved forecast. */
export function TomorrowWeather({ trip, day, date }: { trip: Trip; day: Day; date: string }) {
  const { data } = useForecast(dayCentre(trip, day));
  const d = data?.days.find((x) => x.date === date);
  if (!d) return null;
  const w = weatherLabel(d.code);
  return <p>{w.icon} {w.text} · {dayLine(d)}</p>;
}

/**
 * Bookings for today. One that spans several days (a hotel) is shown in full
 * on its first day and as a single line after that.
 */
export function TodayBooking({ trip, b, dayId }: { trip: Trip; b: Booking; dayId: string }) {
  const [full, setFull] = useState(false);
  const order = trip.days.map((d) => d.id).filter((id) => b.dayIds.includes(id));
  const nth = order.indexOf(dayId);
  if (nth <= 0 || full) return <BookingCard trip={trip} b={b} onEdit={() => go(tripHref(trip.id, 'bookings'))} />;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(b.ref);
      toast('Reference copied');
    } catch {
      toast('Copy isn’t allowed here');
    }
  };
  return (
    <div class="bk-mini">
      <span aria-hidden="true">{kindIcon(b.kind || b.title)}</span>
      <div class="t">
        <b>{b.title}</b>
        <small>Day {nth + 1} of {order.length}{b.ref ? ` · Ref ${b.ref}` : ''}</small>
      </div>
      {b.ref && <button type="button" class="btn" onClick={copy}>Copy ref</button>}
      {b.mapQuery && (
        <a class="btn" href={/^https?:/i.test(b.mapQuery) ? b.mapQuery : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.mapQuery)}`} {...ext}>Map</a>
      )}
      <button type="button" class="btn" onClick={() => setFull(true)}>Show all</button>
    </div>
  );
}
