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
/**
 * Hours to step from `hourStart`: 1 when its Madrid day matches, otherwise as far as possible without leaving that
 * day. A Madrid day has 23 to 25 real hours, so `23 - hour` real hours forward (or `hour - 1` back) always stays in
 * it, and the next step reaches the adjacent day's first or last hour. This keeps a search for a rare date such as
 * 29 February at about two formatted hours per day instead of 24 (Codex P2 on #108).
 */
function step(cron: DiscoveryCron, hourStart: number, forward: boolean): number | "match" {
  const wall = wallHour(hourStart);
  if (cron.months.has(wall.month) && cron.days.has(wall.day) && cron.weekdays.has(wall.weekday))
    return cron.hours.has(wall.hour) ? "match" : 1;
  return Math.max(1, forward ? 23 - wall.hour : wall.hour - 1);
}

/** Largest day of each month, leap years included. */
const monthDays = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function evaluable(expression: string): DiscoveryCron | null {
  const cron = parseDiscoveryCron(expression);
  if (!cron || cron.ambiguousDays) return null;
  // A date no month has (30 February, 31 April) never matches: answer at once instead of scanning the horizon.
  const reachable = [...cron.months].some((month) => [...cron.days].some((day) => day <= monthDays[month]));
  return reachable ? cron : null;
}

/** Latest slot at or before `at`, or `null` (also for an expression this evaluator cannot show). */
export function latestDiscoverySlot(expression: string, at: Date): Date | null {
  const cron = evaluable(expression);
  if (!cron) return null;
  const now = at.getTime();
  const minutes = [...cron.minutes].sort((a, b) => b - a);
  const first = Math.floor(now / hourMs) * hourMs;
  for (let index = 0; index <= horizonHours;) {
    const hourStart = first - index * hourMs;
    const next = step(cron, hourStart, false);
    if (next !== "match") {
      index += next;
      continue;
    }
    for (const minute of minutes) {
      const slot = hourStart + minute * minuteMs;
      if (slot <= now) return new Date(slot);
    }
    index += 1;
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
  for (let index = 0; index <= horizonHours;) {
    const hourStart = first + index * hourMs;
    const next = step(cron, hourStart, true);
    if (next !== "match") {
      index += next;
      continue;
    }
    for (const minute of minutes) {
      const slot = hourStart + minute * minuteMs;
      if (slot > now) return new Date(slot);
    }
    index += 1;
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
