// Trims the Agenda's time-grid (week/day views) to roughly when a single
// viewed student actually has class, instead of always showing the full
// day — a student with only morning classes gets a morning-sized grid
// (saving the empty afternoon/evening below it); anyone with an
// afternoon or evening class just starts the grid at noon instead of
// trying to pinpoint an exact narrower window, since evening classes
// can run late and there's nothing to trim off the bottom there anyway.
const DEFAULT_MIN = "07:00:00";
const NOON_MINUTES = 12 * 60;

function parseMinutes(value: string): number | null {
  const m = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function toTimeString(minutes: number): string {
  const h = Math.min(23, Math.floor(minutes / 60));
  return `${String(h).padStart(2, "0")}:00:00`;
}

export function computeStudentSlotRange(
  lessonSchedule: unknown
): { slotMinTime: string; slotMaxTime?: string } {
  const entries = Array.isArray(lessonSchedule) ? lessonSchedule : [];
  const starts: number[] = [];
  const ends: number[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const start = (entry as Record<string, unknown>).start;
    const end = (entry as Record<string, unknown>).end;
    const startMin = typeof start === "string" ? parseMinutes(start) : null;
    const endMin = typeof end === "string" ? parseMinutes(end) : null;
    if (startMin !== null) starts.push(startMin);
    if (endMin !== null) ends.push(endMin);
  }
  if (starts.length === 0) return { slotMinTime: DEFAULT_MIN };

  const latestStart = Math.max(...starts);
  if (latestStart >= NOON_MINUTES) return { slotMinTime: "12:00:00" };

  // Morning-only — also trim the bottom, one hour past the latest class
  // actually ends (or starts, if no end time is on record).
  const latestEnd = ends.length > 0 ? Math.max(...ends) : latestStart + 60;
  return { slotMinTime: DEFAULT_MIN, slotMaxTime: toTimeString(latestEnd + 60) };
}
