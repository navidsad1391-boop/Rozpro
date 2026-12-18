export type JalaliParts = { year: number; month: number; day: number };

const partsFormatter = new Intl.DateTimeFormat('en-u-ca-persian', {
  year: 'numeric', month: 'numeric', day: 'numeric',
});

export function jalaliParts(date: Date): JalaliParts {
  const parts = partsFormatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

export function jalaliMonthStart(date: Date): Date {
  const current = jalaliParts(date);
  const result = new Date(date);
  for (let i = 0; i < 40; i += 1) {
    const parts = jalaliParts(result);
    if (parts.year === current.year && parts.month === current.month && parts.day === 1) return result;
    result.setDate(result.getDate() - 1);
  }
  return result;
}

export function shiftJalaliMonth(date: Date, delta: number): Date {
  const current = jalaliParts(date);
  const monthIndex = current.year * 12 + current.month - 1 + delta;
  const targetYear = Math.floor(monthIndex / 12);
  const targetMonth = (monthIndex % 12 + 12) % 12 + 1;
  for (let offset = -400; offset <= 400; offset += 1) {
    const candidate = new Date(date);
    candidate.setDate(candidate.getDate() + offset);
    const parts = jalaliParts(candidate);
    if (parts.year === targetYear && parts.month === targetMonth && parts.day === 1) return candidate;
  }
  return date;
}

export function jalaliCalendar(date: Date): Array<{ date: Date; parts: JalaliParts; inMonth: boolean }> {
  const start = jalaliMonthStart(date);
  const current = jalaliParts(start);
  const offset = (start.getDay() + 1) % 7;
  return Array.from({ length: 42 }, (_, index) => {
    const cellDate = new Date(start);
    cellDate.setDate(start.getDate() + index - offset);
    const parts = jalaliParts(cellDate);
    return { date: cellDate, parts, inMonth: parts.year === current.year && parts.month === current.month };
  });
}

export function jalaliMonthLabel(date: Date): string {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric' }).format(date);
}

export function gregorianToInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}
