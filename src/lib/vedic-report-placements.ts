import type { BirthChartData, ChartPlanet } from "./birth-chart-data";

const signs = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const rasis = ["Mesha", "Vrishabha", "Mithuna", "Karka", "Simha", "Kanya", "Tula", "Vrischika", "Dhanu", "Makara", "Kumbha", "Meena"];
const lords = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];

function signIndex(name?: string) {
  const value = String(name ?? "").trim().toLowerCase();
  return signs.findIndex((sign, i) => sign.toLowerCase() === value || rasis[i].toLowerCase() === value);
}

// The provider's position is a zodiac index, not a house. Use the same
// sidereal ascendant for every whole-sign house in the report.
export function vedicReportPlacements(input: BirthChartData): BirthChartData {
  const data = { ...input, ...input.data };
  const rows = Array.isArray(data.planet_positions) ? data.planet_positions : [];
  const positions = new Map(rows.map(p => [String(p?.name || "").toLowerCase(), p]));
  const natal = input.chart?.planets ? input.chart : data.chart;
  const rising = positions.get("ascendant")?.rasi?.name || data.planets?.Ascendant?.zodiac_sign ||
    data.lagna || natal?.ascendant?.sidereal?.sign || data.ascendant;
  const asc = signIndex(rising);
  const planets: Record<string, ChartPlanet> = { ...data.planets };
  if (asc >= 0) planets.Ascendant = { ...planets.Ascendant, sign: signs[asc], house: 1 };
  for (const name of ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Rahu", "Ketu"]) {
    const row = positions.get(name.toLowerCase());
    const previous = planets[name] || planets[name.toLowerCase()];
    const fromNatal = natal?.planets?.[name];
    const sign = row?.rasi?.name || previous?.zodiac_sign || fromNatal?.sidereal?.sign || previous?.sign;
    const index = signIndex(sign);
    if (index < 0) continue;
    if (planets[name.toLowerCase()]) delete planets[name.toLowerCase()];
    planets[name] = {
      ...previous, sign: signs[index],
      house: asc >= 0 ? (index - asc + 12) % 12 + 1 : previous?.house,
      nakshatra: row?.nakshatra || fromNatal?.nakshatra || previous?.nakshatra,
    };
  }
  if (asc < 0) return { ...data, planets };
  const result: BirthChartData = { ...data, planets, lagna: rising, lagna_lord: lords[asc] };
  for (const [field, house] of Object.entries({ second: 2, sixth: 6, seventh: 7, tenth: 10, eleventh: 11 })) {
    const index = (asc + house - 1) % 12;
    result[field + "_house"] = signs[index];
    result[field + "_lord"] = lords[index];
  }
  const moon = natal?.planets?.Moon?.nakshatra;
  result.moon_sign = planets.Moon?.sign || data.moon_sign;
  result.sun_sign = planets.Sun?.sign || data.sun_sign;
  result.moon_nakshatra = data.kundli?.nakshatra_details?.nakshatra?.name || data.moon_nakshatra || moon?.name;
  result.moon_nakshatra_pada = data.kundli?.nakshatra_details?.nakshatra?.pada || data.moon_nakshatra_pada || moon?.pada;
  const periods = data.dasha?.mahadashas;
  if (Array.isArray(periods)) {
    const active = periods.find(p => p?.ruler && p.ruler === data.dasha?.current_period?.mahadasha);
    if (active?.end_date) result.mahadasha_end = active.end_date;
  }
  return result;
}
