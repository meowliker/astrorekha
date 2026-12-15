export type BirthDateParts = [string, string, string];

function maximumDay([month, , year]: BirthDateParts) {
  const m = Number(month);
  if (m < 1 || m > 12) return 31;
  return new Date(Date.UTC(year.length === 4 ? Number(year) : 2000, m, 0)).getUTCDate();
}

export function editBirthDatePart(parts: BirthDateParts, index: number, raw: string) {
  const length = index === 2 ? 4 : 2;
  if (!/^\d*$/.test(raw) || raw.length > length) return null;
  let value = raw;
  const limit = index === 0 ? 12 : maximumDay(parts);
  if (index < 2) {
    if (raw.length === 2 && (Number(raw) < 1 || Number(raw) > limit)) return null;
    if (raw.length === 1 && Number(raw) > Math.floor(limit / 10)) value = `0${raw}`;
  }
  const next: BirthDateParts = [...parts];
  next[index] = value;
  // A changed month/year can invalidate a previously entered day (e.g. February 29).
  const clearDay = index !== 1 && next[1].length === 2 && Number(next[1]) > maximumDay(next);
  if (clearDay) next[1] = "";
  return { parts: next, focus: clearDay ? 1 : value.length === length && index < 2 ? index + 1 : index };
}

export function birthDatePartsToIso(parts: BirthDateParts) {
  if (parts[0].length !== 2 || parts[1].length !== 2 || parts[2].length !== 4) return "";
  const [month, day, year] = parts;
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > maximumDay(parts)) return "";
  return `${year}-${month}-${day}`;
}
