export const previewSigns = [
  { name: "Aries", image: "/astro-map/zodiac/aries.svg", start: 321, end: 419 },
  { name: "Taurus", image: "/astro-map/zodiac/taurus.svg", start: 420, end: 520 },
  { name: "Gemini", image: "/astro-map/zodiac/gemini.svg", start: 521, end: 620 },
  { name: "Cancer", image: "/astro-map/zodiac/cancer.svg", start: 621, end: 722 },
  { name: "Leo", image: "/astro-map/zodiac/leo.svg", start: 723, end: 822 },
  { name: "Virgo", image: "/astro-map/zodiac/virgo.svg", start: 823, end: 922 },
  { name: "Libra", image: "/astro-map/zodiac/libra.svg", start: 923, end: 1022 },
  { name: "Scorpio", image: "/astro-map/zodiac/scorpio.svg", start: 1023, end: 1121 },
  { name: "Sagittarius", image: "/astro-map/zodiac/sagittarius.svg", start: 1122, end: 1221 },
  { name: "Capricorn", image: "/astro-map/zodiac/capricorn.svg", start: 1222, end: 1231 },
  { name: "Aquarius", image: "/astro-map/zodiac/aquarius.svg", start: 120, end: 218 },
  { name: "Pisces", image: "/astro-map/zodiac/pisces.svg", start: 219, end: 320 },
] as const;

/** Date-only Western zodiac preview for the birth-date screen. */
export function birthDateZodiacPreview(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1900 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  const monthDay = month * 100 + day;
  // Conventional Western Sun-sign dates; the year and birth time do not affect this preview.
  let index = 9; // Capricorn spans the year boundary.
  for (let i = 0; i < previewSigns.length; i++) {
    if (monthDay >= previewSigns[i].start && monthDay <= previewSigns[i].end) {
      index = i;
      break;
    }
  }
  return {
    current: previewSigns[index],
    previous: previewSigns[(index + 11) % 12],
    next: previewSigns[(index + 1) % 12],
  };
}
