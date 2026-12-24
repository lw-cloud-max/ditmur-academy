/**
 * Pure dashboard aggregations. Kept free of Prisma/Next imports so the
 * numbers can be unit-tested directly.
 */

export type AttendanceRow = { date: Date | string; status: string };
export type WeekDay = { label: string; rate: number | null; present: number; absent: number; late: number };
export type LevelBucket = { level: string; classes: number; students: number; pct: number };
export type CalendarRow = { id: string; title: string; date: Date | string; type?: string | null; description?: string | null };

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Local-calendar day key, so "today" matches what staff see on screen. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function bucket(rows: AttendanceRow[], key: string) {
  const tally = { present: 0, absent: 0, late: 0 };
  for (const row of rows) {
    const when = typeof row.date === 'string' ? new Date(row.date) : row.date;
    if (dayKey(when) !== key) continue;
    if (row.status === 'PRESENT') tally.present += 1;
    else if (row.status === 'ABSENT') tally.absent += 1;
    else if (row.status === 'LATE') tally.late += 1;
  }
  return tally;
}

/**
 * Last seven days (ending today) as attendance rates.
 * Rate counts LATE as attended: (present + late) / marked.
 * Days with no register taken report rate null (drawn as an empty bar).
 */
export function weekSeries(rows: AttendanceRow[], now: Date): WeekDay[] {
  const days: WeekDay[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const tally = bucket(rows, dayKey(date));
    const marked = tally.present + tally.absent + tally.late;
    days.push({
      label: DAY_LABELS[date.getDay()],
      rate: marked === 0 ? null : ((tally.present + tally.late) / marked) * 100,
      ...tally
    });
  }
  return days;
}

/** Today's register snapshot: headcounts plus the attended rate. */
export function todaySnapshot(rows: AttendanceRow[], now: Date) {
  const tally = bucket(rows, dayKey(now));
  const marked = tally.present + tally.absent + tally.late;
  return { ...tally, marked, rate: marked === 0 ? null : ((tally.present + tally.late) / marked) * 100 };
}

/** Students grouped by their class level (free text), largest group first. */
export function levelBuckets(students: { class: { name: string; level: string | null } | null }[]): LevelBucket[] {
  const groups = new Map<string, { classes: Set<string>; students: number }>();
  for (const student of students) {
    const level = student.class?.level?.trim() || 'Unassigned';
    const entry = groups.get(level) ?? { classes: new Set<string>(), students: 0 };
    entry.students += 1;
    if (student.class?.name) entry.classes.add(student.class.name);
    groups.set(level, entry);
  }
  const total = students.length || 1;
  return [...groups.entries()]
    .map(([level, entry]) => ({
      level,
      classes: entry.classes.size,
      students: entry.students,
      pct: Math.round((entry.students / total) * 1000) / 10
    }))
    .sort((a, b) => b.students - a.students || a.level.localeCompare(b.level));
}

/** Future (or today's) calendar events, soonest first, capped. */
export function upcomingEvents(events: CalendarRow[], now: Date, take = 4): CalendarRow[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return events
    .filter(event => (typeof event.date === 'string' ? new Date(event.date) : event.date).getTime() >= startOfToday)
    .sort((a, b) => (typeof a.date === 'string' ? new Date(a.date) : a.date).getTime() - (typeof b.date === 'string' ? new Date(b.date) : b.date).getTime())
    .slice(0, take);
}

/**
 * First name for the greeting line. "System Admin" would otherwise greet
 * the user as "System", so role-like names fall back to "Admin".
 */
export function greetingName(name?: string | null): string {
  const cleaned = (name || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'there';
  const lower = cleaned.toLowerCase();
  if (lower === 'admin' || lower.includes('system admin') || lower.includes('administrator')) return 'Admin';
  const first = cleaned.split(' ')[0].replace(/[^A-Za-z'-]/g, '');
  return first || 'there';
}

/** "Good morning/afternoon/evening" by local hour. */
export function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
