// GitHub dates are civil dates. Keep them as YYYY-MM-DD for both profile graphics.
export const owner = 'IsKenKenYa';

export async function publicCalendar(year) {
  const range = year ? `?from=${year}-01-01&to=${year}-12-31` : '';
  const page = await fetch(`https://github.com/users/${owner}/contributions${range}`, {
    signal: AbortSignal.timeout(30000),
  });
  if (!page.ok) throw new Error(`Calendar HTTP ${page.status}`);
  const html = await page.text();
  return Array.from(html.matchAll(/<td\b[^>]*data-date="([\d-]+)"[^>]*data-level="(\d)"/g),
    ([, date, level]) => ({ date, level: Number(level) }));
}

export function streaks(days, joined, today) {
  const levels = new Map(days.map(day => [day.date, day.level]));
  let current = null;
  let longest = null;
  // UTC arithmetic keeps consecutive calendar dates exactly one day apart.
  for (let time = Date.parse(joined); time <= Date.parse(today); time += 86400000) {
    const date = new Date(time).toISOString().slice(0, 10);
    const level = levels.get(date);
    // Today's unfinished day cannot break yesterday's streak.
    if (date === today && (level === undefined || level === 0)) break;
    if (!Number.isInteger(level) || level < 0 || level > 4) {
      throw new Error(`Missing or invalid GitHub contribution level on ${date}`);
    }
    if (!level) {
      current = null;
      continue;
    }
    current = { start: current?.start ?? date, end: date, length: (current?.length ?? 0) + 1 };
    if (!longest || current.length > longest.length) longest = current;
  }
  return { current, longest };
}
