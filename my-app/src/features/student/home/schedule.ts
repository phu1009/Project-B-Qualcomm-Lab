import type { TimetableClass } from '@/api/timetable.api';

export const DAY_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export interface WeekDay {
  dayOfWeek: number; // 0 = Sunday ... 6 = Saturday, as in the timetable
  date: Date;
  isToday: boolean;
}

// Monday-first week containing `today`.
export function currentWeek(today = new Date()): WeekDay[] {
  const monday = new Date(today);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + i);
    return {
      dayOfWeek: date.getDay(),
      date,
      isToday: date.toDateString() === today.toDateString(),
    };
  });
}

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function hhmm(time: string): string {
  return time.slice(0, 5);
}

export function fromMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export type ClassState = 'live' | 'upcoming' | 'ended' | 'other-day';

export function classState(cls: TimetableClass, now = new Date()): ClassState {
  if (cls.day_of_week !== now.getDay()) return 'other-day';
  const minute = now.getHours() * 60 + now.getMinutes();
  if (minute < minutesOf(cls.start_time)) return 'upcoming';
  if (minute >= minutesOf(cls.end_time)) return 'ended';
  return 'live';
}

export function classesOn(classes: TimetableClass[], dayOfWeek: number): TimetableClass[] {
  return classes
    .filter((c) => c.day_of_week === dayOfWeek)
    .sort((a, b) => minutesOf(a.start_time) - minutesOf(b.start_time));
}

export type TimelineEntry =
  | { kind: 'slot'; start: number; current: boolean }
  | { kind: 'class'; cls: TimetableClass; live: boolean };

// 30-minute rows for the Timelines view; a class replaces the rows it covers.
export function timeline(dayClasses: TimetableClass[], isToday: boolean, now = new Date()): TimelineEntry[] {
  const starts = dayClasses.map((c) => minutesOf(c.start_time));
  const ends = dayClasses.map((c) => minutesOf(c.end_time));
  const first = Math.min(8 * 60, ...starts.map((s) => s - (s % 30)));
  const last = Math.max(18 * 60, ...ends);
  const minute = now.getHours() * 60 + now.getMinutes();
  const entries: TimelineEntry[] = [];
  let t = first;
  while (t < last) {
    const cls = dayClasses.find((c) => minutesOf(c.start_time) < t + 30 && minutesOf(c.end_time) > t);
    if (cls) {
      const live = isToday && minute >= minutesOf(cls.start_time) && minute < minutesOf(cls.end_time);
      entries.push({ kind: 'class', cls, live });
      const end = minutesOf(cls.end_time);
      t = Math.max(t + 30, end - (end % 30) + (end % 30 ? 30 : 0));
      continue;
    }
    entries.push({ kind: 'slot', start: t, current: isToday && minute >= t && minute < t + 30 });
    t += 30;
  }
  return entries;
}
