/**
 * Numeric five-field UNIX cron in Europe/Madrid, as the Engine's `DiscoveryCron` (engine #385). Used only to SHOW
 * the schedule of a Discovery query; the Engine validates and runs. The contract vectors published by the Engine
 * (`discoveryCronVectors.v1.json`) keep both evaluations aligned, including the spring gap and the autumn overlap.
 *
 * Semantics: an instant is a slot when it falls on a minute boundary and its Madrid wall time (with the offset in
 * force at that instant) matches the expression. A wall time inside the spring gap never happens; one inside the
 * autumn overlap happens twice, once per offset.
 */

export const discoveryCronZone = "Europe/Madrid";
const maxLength = 256;
const shape = /^[0-9*,/-]+(?:\s+[0-9*,/-]+){4}$/;
/** minute, hour, day of month, month, day of week (0 and 7 are Sunday). */
const bounds = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
] as const;

export interface DiscoveryCron {
  minutes: ReadonlySet<number>;
  hours: ReadonlySet<number>;
  days: ReadonlySet<number>;
  months: ReadonlySet<number>;
  weekdays: ReadonlySet<number>;
  /** Both day fields restricted: classic cron ORs them, and the Engine library's choice is not covered by vectors. */
  ambiguousDays: boolean;
}

function field(text: string, [min, max]: readonly [number, number]): Set<number> | null {
  const values = new Set<number>();
  for (const part of text.split(",")) {
    const match = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!match) return null;
    const [, range, stepText] = match;
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isSafeInteger(step) || step < 1) return null;
    let from = min;
    let to = max;
    if (range !== "*") {
      const [a, b] = range.split("-").map(Number);
      from = a;
      // `a/n` runs from a to the end of the range, as in the Engine's parser; a bare `a` is one value.
      to = b ?? (stepText === undefined ? a : max);
    }
    if (from < min || to > max || from > to) return null;
    for (let value = from; value <= to; value += step) values.add(value);
  }
  return values;
}

/** Parses a numeric five-field expression; `null` when the Engine would reject it or this evaluator cannot show it. */
export function parseDiscoveryCron(expression: string): DiscoveryCron | null {
  if (
    typeof expression !== "string" ||
    expression.length === 0 ||
    expression.length > maxLength ||
    expression !== expression.trim() ||
    !shape.test(expression)
  )
    return null;
  const parts = expression.split(/\s+/);
  const parsed = parts.map((text, index) => field(text, bounds[index]));
  if (parsed.some((value) => value === null)) return null;
  const [minutes, hours, days, months, weekdays] = parsed as Set<number>[];
  if (weekdays.has(7)) weekdays.add(0);
  return {
    minutes,
    hours,
    days,
    months,
    weekdays,
    ambiguousDays: parts[2] !== "*" && parts[4] !== "*",
  };
}

const madrid = new Intl.DateTimeFormat("en-GB", {
  timeZone: discoveryCronZone,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  weekday: "short",
});
const weekdayIndex: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const hourMs = 3_600_000;
const minuteMs = 60_000;
/** Feb 29 recurs within four years; five bound every valid expression and keep the search finite. */
const horizonHours = 5 * 366 * 24;

/** Madrid wall fields of a UTC hour start. Madrid changes offset only on whole UTC hours, so they hold for 60 min. */
function wallHour(hourStart: number) {
  const parts = Object.fromEntries(madrid.formatToParts(new Date(hourStart)).map((p) => [p.type, p.value]));
  return {
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    weekday: weekdayIndex[parts.weekday],
  };
}
function hourMatches(cron: DiscoveryCron, hourStart: number): boolean {
  const wall = wallHour(hourStart);
  return (
    cron.months.has(wall.month) &&
    cron.days.has(wall.day) &&
    cron.weekdays.has(wall.weekday) &&
    cron.hours.has(wall.hour)
  );
}

function evaluable(expression: string): DiscoveryCron | null {
  const cron = parseDiscoveryCron(expression);
  return cron && !cron.ambiguousDays ? cron : null;
}

/** Latest slot at or before `at`, or `null` (also for an expression this evaluator cannot show). */
export function latestDiscoverySlot(expression: string, at: Date): Date | null {
  const cron = evaluable(expression);
  if (!cron) return null;
  const now = at.getTime();
  const minutes = [...cron.minutes].sort((a, b) => b - a);
  const first = Math.floor(now / hourMs) * hourMs;
  for (let index = 0; index <= horizonHours; index += 1) {
    const hourStart = first - index * hourMs;
    if (!hourMatches(cron, hourStart)) continue;
    for (const minute of minutes) {
      const slot = hourStart + minute * minuteMs;
      if (slot <= now) return new Date(slot);
    }
  }
  return null;
}

/** Earliest slot strictly after `at`, or `null` (also for an expression this evaluator cannot show). */
export function nextDiscoverySlot(expression: string, at: Date): Date | null {
  const cron = evaluable(expression);
  if (!cron) return null;
  const now = at.getTime();
  const minutes = [...cron.minutes].sort((a, b) => a - b);
  const first = Math.floor(now / hourMs) * hourMs;
  for (let index = 0; index <= horizonHours; index += 1) {
    const hourStart = first + index * hourMs;
    if (!hourMatches(cron, hourStart)) continue;
    for (const minute of minutes) {
      const slot = hourStart + minute * minuteMs;
      if (slot > now) return new Date(slot);
    }
  }
  return null;
}

/** Madrid wall time of a slot, for display: «14/12/2026 10:00 (Madrid)». */
export function formatDiscoverySlot(slot: Date): string {
  return (
    new Intl.DateTimeFormat("es-ES", {
      timeZone: discoveryCronZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(slot) + " (Madrid)"
  );
}
