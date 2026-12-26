import { describe, expect, it } from 'vitest';
import { fmtClock, fmtDur, leaveBy, legLeaveBy, parseDuration, parseTime, shiftTimeText } from '../src/logic/today';
import { addStop, fitDayToNow, removeStop, reorderStop, shiftStops, sortOrderByTime, updateStop } from '../src/logic/stops';
import { moveTrip, shiftDateText } from '../src/model/factory';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';
import { hourIcon, hoursFor, parseForecast, weatherLabel, withTemps } from '../src/ui/weather';
import { convert } from '../src/logic/expenses';
import type { Day, Leg, Stop } from '../src/model/schema';

const stop = (id: string, time = '', extra: Partial<Stop> = {}): Stop => ({ id, time, name: id.toUpperCase(), mapQuery: '', notes: '', geo: null, ...extra });
const leg = (mode: string): Leg => ({ mode, duration: '', how: [], travelMode: '', choice: '', shortlist: [] });
const day = (): Day =>
  ({
    id: 'd', date: '2027-05-13', title: '', base: '', stay: '', plan: '', international: '', local: '', areaIds: [],
    stops: [stop('a', '09:00'), stop('b', '11:00'), stop('c', '12:30')],
    legs: [leg('a→b'), leg('b→c')],
    tips: [], liveLinks: [], infoBoxes: [],
  }) as unknown as Day;

describe('travel durations and leaving time', () => {
  it('reads durations', () => {
    expect(parseDuration('about 10 min')).toBe(10);
    expect(parseDuration('1 h 20 min')).toBe(80);
    expect(parseDuration('1.5 hours')).toBe(90);
    expect(parseDuration('2h')).toBe(120);
    expect(parseDuration('10–15 min')).toBe(15);
    expect(parseDuration('45 mins by bus')).toBe(45);
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('a short walk')).toBeNull();
  });
  it('works out when to leave', () => {
    expect(leaveBy('11:00', 'about 10 min')).toBe(650);
    expect(fmtClock(650)).toBe('10:50');
    expect(leaveBy('', '10 min')).toBeNull();
    expect(leaveBy('11:00', 'walk')).toBeNull();
    expect(fmtClock(-30)).toBe('23:30');
  });
  it('reads one duration, not several options added together', () => {
    expect(parseDuration('1 hour and 20 minutes')).toBe(80);
    expect(parseDuration('1,5 hours')).toBe(90);
    expect(parseDuration('about 1 h by train, 74–120 min by bus')).toBeNull();
    expect(parseDuration('10 min walk or 25 min by bus')).toBeNull();
  });
  it('only shows "leave by" when there is one clear answer', () => {
    expect(legLeaveBy('Walk', 'about 10 min', '11:00', '10:00')).toBe(650);
    // Flights: the ticket's departure time counts, not landing minus flight time.
    expect(legLeaveBy('Flight', 'about 1 h 30 min', '15:30', '12:00')).toBeNull();
    expect(legLeaveBy('Fly to Osaka', '1 h', '15:30', '')).toBeNull();
    // Several ways to get there, or a time range for the next stop.
    expect(legLeaveBy('Bus or train', 'about 1 h by train, 74–120 min by bus', '18:00', '15:00')).toBeNull();
    expect(legLeaveBy('Train', '40 min', '~17:00–18:30', '15:00')).toBeNull();
    // Never earlier than the stop you leave from; the same minute is fine.
    expect(legLeaveBy('Bus', '90 min', '10:00', '09:00')).toBeNull();
    expect(legLeaveBy('Shuttle', '40–50 min', '09:00', '08:10')).toBe(490);
    expect(legLeaveBy('Train', '40 min', '10:00', '~09:00–09:15')).toBe(560);
    expect(legLeaveBy('Walk', '10 min', '10:00', 'Morning')).toBe(590);
  });
  it('never shows "leave by" on a flight or before the previous stop, on any day of the demo trip', () => {
    const trip = normalizeTrip(structuredClone(demo));
    let shown = 0;
    for (const d of trip.days)
      d.legs.forEach((l, k) => {
        const from = d.stops[k];
        const to = d.stops[k + 1];
        if (!from || !to) return;
        const t = legLeaveBy(l.mode, l.duration, to.time, from.time);
        if (t === null) return;
        shown++;
        expect(/flight/i.test(l.mode)).toBe(false);
        const f = parseTime(from.time);
        if (f !== null) expect(t).toBeGreaterThanOrEqual(f);
      });
    expect(shown).toBeGreaterThan(0);
  });
});

describe('moving times', () => {
  it('shifts times and keeps the rest of the text', () => {
    expect(shiftTimeText('09:30', 15)).toBe('09:45');
    expect(shiftTimeText('~10:00', 30)).toBe('~10:30');
    expect(shiftTimeText('14:00–16:00', 60)).toBe('15:00–17:00');
    expect(shiftTimeText('9am', 30)).toBe('09:30');
    expect(shiftTimeText('23:50', 20)).toBe('00:10');
    expect(shiftTimeText('Morning', 30)).toBe('Morning');
    expect(shiftTimeText('', 30)).toBe('');
  });
  it('shifts only the stops from a point on', () => {
    const d = shiftStops(day(), 1, 30);
    expect(d.stops.map((s) => s.time)).toEqual(['09:00', '11:30', '13:00']);
  });
});

describe('quick stop edits', () => {
  it('changes one stop', () => {
    const d = updateStop(day(), 'b', { time: '11:15', notes: 'Bring water' });
    expect(d.stops[1]).toMatchObject({ time: '11:15', notes: 'Bring water', name: 'B' });
    expect(d.stops[0]).toEqual(day().stops[0]);
  });
  it('a pasted link pins the stop; removing it clears the pin; empty name is ignored', () => {
    let d = updateStop(day(), 'b', { mapQuery: 'https://www.google.com/maps/place/X/@38.71,-9.13,17z' });
    expect(d.stops[1].geo).toMatchObject({ lat: 38.71, lng: -9.13, manual: true });
    d = updateStop(d, 'b', { mapQuery: '' });
    expect(d.stops[1].geo).toBeNull();
    expect(updateStop(day(), 'b', { name: '  ' }).stops[1].name).toBe('B');
    // A pin given with the change (from a saved place) stays, also when the old link had a position.
    const linked = updateStop(day(), 'b', { mapQuery: 'https://www.google.com/maps/place/X/@38.71,-9.13,17z' });
    const geo = { lat: 1, lng: 2, query: 'Y', manual: true };
    expect(updateStop(linked, 'b', { name: 'Y', mapQuery: '', geo }).stops[1].geo).toEqual(geo);
  });
  it('adding keeps one leg per gap', () => {
    const d = addStop(day(), stop('z', '18:00'));
    expect(d.stops.map((s) => s.id)).toEqual(['a', 'b', 'c', 'z']);
    expect(d.legs.map((l) => l.mode)).toEqual(['a→b', 'b→c', '']);
  });
  it('removing keeps travel info only between stops that were already together', () => {
    expect(removeStop(day(), 'b').legs.map((l) => l.mode)).toEqual(['']);
    expect(removeStop(day(), 'c').legs.map((l) => l.mode)).toEqual(['a→b']);
    expect(removeStop(day(), 'a').legs.map((l) => l.mode)).toEqual(['b→c']);
  });
});

describe('reordering stops', () => {
  it('moves a stop anywhere and keeps travel info only between stops that stay together', () => {
    const d = reorderStop(day(), 'a', 2); // b, c, a
    expect(d.stops.map((s) => s.id)).toEqual(['b', 'c', 'a']);
    expect(d.legs.map((l) => l.mode)).toEqual(['b→c', '']);
    const e = reorderStop(day(), 'c', 0); // c, a, b
    expect(e.stops.map((s) => s.id)).toEqual(['c', 'a', 'b']);
    expect(e.legs.map((l) => l.mode)).toEqual(['', 'a→b']);
    expect(reorderStop(day(), 'b', 1)).toEqual(day());
  });
  it('sorts by time, keeping untimed stops after the one before them', () => {
    const items = [{ t: '12:00' }, { t: 'Lunch' }, { t: '09:00' }, { t: '' }, { t: '10:30' }];
    expect(sortOrderByTime(items, (x) => x.t).map((x) => x.t)).toEqual(['09:00', '', '10:30', '12:00', 'Lunch']);
  });
  it('shows travel times with ~', () => {
    expect(fmtDur('about 10 min')).toBe('~10 min');
    expect(fmtDur('About 1 h, approx. 2 h by bus')).toBe('~1 h, ~2 h by bus');
    expect(fmtDur('15 min')).toBe('15 min');
    expect(parseDuration('~10 min')).toBe(10);
  });
});

describe('demo day fitted to now', () => {
  // Stops at 09:00, 11:00, 12:30
  it('puts the second stop about 20 minutes away', () => {
    expect(fitDayToNow(day(), 600)).toBe(600 + 20 - 660); // 10:00 now → stop 2 at 10:20
  });
  it('never pushes stops past midnight or before 00:00', () => {
    expect(fitDayToNow(day(), 23 * 60)).toBe(1439 - 750); // late evening: last stop at 23:59
    expect(fitDayToNow(day(), 10)).toBe(-540); // just after midnight: first stop at 00:00
    expect(fitDayToNow({ ...day(), stops: [] }, 600)).toBe(0);
  });
});

describe('moving a trip to new dates', () => {
  it('rewrites written dates in booking lines', () => {
    expect(shiftDateText('Wed 12 May · home → Lisbon T1', '2027-05-12', 1)).toBe('Thu 13 May · home → Lisbon T1');
    expect(shiftDateText('12 → 15 May · 3 nights', '2027-05-12', 20)).toBe('1 → 4 Jun · 3 nights');
    expect(shiftDateText('12 → 15 May · 3 nights', '2027-05-12', 17)).toBe('29 May → 1 Jun · 3 nights');
    expect(shiftDateText('12 → 15 May · 3 nights', '2027-05-12', -1)).toBe('11 → 14 May · 3 nights');
    expect(shiftDateText('Sat 15 May · 10:00', '2027-05-12', -145)).toBe('Mon 21 Dec · 10:00');
    expect(shiftDateText('Fri 1 Jan', '2026-12-30', 1)).toBe('Sat 2 Jan');
    expect(shiftDateText('No dates here', '2027-05-12', 3)).toBe('No dates here');
  });
  it('moves days, bookings and expenses together', () => {
    const t = moveTrip(normalizeTrip(demo), '2026-12-21');
    expect(t.startDate).toBe('2026-12-21');
    expect(t.days.map((d) => d.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
    expect(t.endDate).toBe('2026-12-25');
    expect(t.bookings.find((b) => b.id === 'b-fado')?.dateLine).toBe('Tue 22 Dec · 20:30 · Alfama');
    expect(t.expenses.find((e) => e.id === 'e3')?.date).toBe('2026-12-22');
    expect(t.days[1].stops).toEqual(normalizeTrip(demo).days[1].stops);
  });
});

describe('weather and converter', () => {
  it('reads an Open-Meteo forecast', () => {
    const f = parseForecast(
      {
        current: { temperature_2m: 18.4, weather_code: 2, time: '2027-05-13T10:15' },
        daily: { time: ['2027-05-13', '2027-05-14'], weather_code: [2, 61], temperature_2m_max: [21.2, 19], temperature_2m_min: [13.1, 12], precipitation_probability_max: [10, 80] },
        hourly: {
          time: ['2027-05-13T09:00', '2027-05-13T10:00', '2027-05-13T11:00', '2027-05-14T09:00'],
          temperature_2m: [15, 16.4, 18, 14],
          weather_code: [1, 2, 3, 61],
          precipitation_probability: [0, 5, 20, 70],
        },
      },
      1000,
    );
    expect(f).toMatchObject({
      fetchedAt: 1000,
      now: { temp: 18.4, code: 2, time: '2027-05-13T10:15' },
      days: [
        { date: '2027-05-13', code: 2, max: 21.2, min: 13.1, rain: 10 },
        { date: '2027-05-14', code: 61, max: 19, min: 12, rain: 80 },
      ],
    });
    expect(f!.hours).toHaveLength(4);
    // Today from the place's current hour (10:15 there, fetched just now); other days all hours.
    expect(hoursFor(f, '2027-05-13', true, 1000).map((h) => h.time.slice(11))).toEqual(['10:00', '11:00']);
    // An hour after fetching it's 11:15 there.
    expect(hoursFor(f, '2027-05-13', true, 1000 + 3600_000).map((h) => h.time.slice(11))).toEqual(['11:00']);
    expect(hoursFor(f, '2027-05-14').map((h) => h.temp)).toEqual([14]);
    expect(hourIcon(0, '2027-05-13T23:00')).toBe('🌙');
    expect(hourIcon(0, '2027-05-13T12:00')).toBe('☀️');
    expect(parseForecast({})).toBeNull();
    expect(weatherLabel(61).text).toBe('Rain');
    expect(weatherLabel(1234).text).toBe('Weather');
  });
  it('leaves out days and hours that come back without temperatures', () => {
    const f = parseForecast({
      daily: { time: ['2027-05-13', '2027-05-14'], weather_code: [2, null], temperature_2m_max: [21, null], temperature_2m_min: [0, null] },
      hourly: { time: ['2027-05-13T09:00', '2027-05-14T09:00'], temperature_2m: [0, null], weather_code: [1, null] },
    })!;
    expect(f.days.map((d) => d.date)).toEqual(['2027-05-13']);
    expect(f.hours.map((h) => h.time)).toEqual(['2027-05-13T09:00']);
    // One saved by an earlier version: the missing temperatures were saved as null.
    const day = { date: '2027-05-14', code: -1, max: NaN, min: NaN, rain: null };
    const saved = JSON.parse(JSON.stringify({ ...f, days: [...f.days, day] }));
    expect(saved.days[1].max).toBeNull();
    expect(withTemps(saved).days.map((d) => d.date)).toEqual(['2027-05-13']);
  });
  it('converts both ways with a cash rate', () => {
    // 1 BND = 115 JPY
    expect(convert(3500, 115, 'BND')).toBe(30.43);
    expect(convert(20, 1 / 115, 'JPY')).toBe(2300);
  });
});
