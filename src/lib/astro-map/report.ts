/** Pure report construction. Never reads or writes the account/soulmate report tables. */
import {
  buildAstrocartographyReport,
  type AstrocartographyBirthData,
  type AstrocartographyLine,
  type AstrocartographyReportData,
} from "../astrocartography-report";
import { reportBirthTime, type Answers } from "./catalog";
export const MAP_PLANETS = [
  "Sun",
  "Moon",
  "Mercury",
  "Venus",
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  "Pluto",
];
const CITIES: [string, string, number, number][] = [
  ["New York", "United States", 40.7128, -74.006],
  ["Los Angeles", "United States", 34.0522, -118.2437],
  ["Chicago", "United States", 41.8781, -87.6298],
  ["Miami", "United States", 25.7617, -80.1918],
  ["Austin", "United States", 30.2672, -97.7431],
  ["Seattle", "United States", 47.6062, -122.3321],
  ["Denver", "United States", 39.7392, -104.9903],
  ["San Francisco", "United States", 37.7749, -122.4194],
  ["Honolulu", "United States", 21.3099, -157.8581],
  ["Toronto", "Canada", 43.6532, -79.3832],
  ["Mexico City", "Mexico", 19.4326, -99.1332],
  ["Lisbon", "Portugal", 38.7223, -9.1393],
  ["London", "United Kingdom", 51.5074, -0.1278],
  ["Paris", "France", 48.8566, 2.3522],
  ["Barcelona", "Spain", 41.3874, 2.1686],
  ["Rome", "Italy", 41.9028, 12.4964],
  ["Berlin", "Germany", 52.52, 13.405],
  ["Dubai", "UAE", 25.2048, 55.2708],
  ["Cape Town", "South Africa", -33.9249, 18.4241],
  ["Bali", "Indonesia", -8.3405, 115.092],
  ["Tokyo", "Japan", 35.6762, 139.6503],
  ["Sydney", "Australia", -33.8688, 151.2093],
  ["Singapore", "Singapore", 1.3521, 103.8198],
  ["Bangkok", "Thailand", 13.7563, 100.5018],
  ["Buenos Aires", "Argentina", -34.6037, -58.3816],
  ["Rio de Janeiro", "Brazil", -22.9068, -43.1729],
  ["Auckland", "New Zealand", -36.8509, 174.7645],
  ["Mumbai", "India", 19.076, 72.8777],
];
export type MapReport = AstrocartographyReportData & {
  version: 1;
  approximate: boolean;
  goals: string[];
  name: string;
  answers: Answers;
};
const rad = (v: number) => (v * Math.PI) / 180;
function vector(lat: number, lng: number) {
  return [
    Math.cos(rad(lat)) * Math.cos(rad(lng)),
    Math.cos(rad(lat)) * Math.sin(rad(lng)),
    Math.sin(rad(lat)),
  ];
}
const dot = (a: number[], b: number[]) =>
  a.reduce((s, v, i) => s + v * b[i], 0);
const angle = (a: number[], b: number[]) =>
  Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
/** Distance to a short great-circle segment, including its endpoints; not sparse vertex distance. */
export function lineDistance(
  lat: number,
  lng: number,
  line: AstrocartographyLine,
) {
  const p = vector(lat, lng);
  let best = Math.PI;
  for (let i = 1; i < line.points.length; i++) {
    const a = vector(line.points[i - 1].lat, line.points[i - 1].lng),
      b = vector(line.points[i].lat, line.points[i].lng);
    best = Math.min(best, angle(p, a), angle(p, b));
    const n = [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ],
      length = Math.hypot(...n);
    if (length < 1e-9) continue;
    const unit = n.map((v) => v / length),
      projection = p.map((v, j) => v - dot(p, unit) * unit[j]),
      m = Math.hypot(...projection);
    if (m < 1e-9) continue;
    const q = projection.map((v) => v / m);
    if (Math.abs(angle(a, q) + angle(q, b) - angle(a, b)) < 1e-6)
      best = Math.min(best, angle(p, q));
  }
  return Math.round(best * 6371);
}
export const GOAL_LINES: Record<string, string[]> = {
  "Career advancement": ["sun-mc", "jupiter-mc", "mercury-mc", "saturn-mc"],
  "Romantic connection": ["venus-dc", "moon-dc", "venus-ac"],
  "Family harmony": ["moon-ic", "venus-ic", "sun-ic"],
  "Financial prosperity": ["jupiter-mc", "venus-mc", "saturn-mc"],
  "Creative inspiration": ["venus-ac", "neptune-ac", "mercury-ac"],
  "Spiritual growth": ["neptune-ic", "jupiter-ac", "moon-ic"],
  "Personal transformation": ["pluto-ac", "uranus-ac", "sun-ac"],
  "Adventure and travel": ["jupiter-ac", "uranus-ac", "mercury-ac"],
};
export function buildMapReport(
  raw: unknown,
  birth: AstrocartographyBirthData,
  answers: Answers,
): MapReport {
  const parsed = buildAstrocartographyReport(raw, birth);
  parsed.lines = parsed.lines.filter((l) => MAP_PLANETS.includes(l.planet));
  for (const planet of MAP_PLANETS)
    for (const a of ["AC", "DC", "MC", "IC"]) {
      const line = parsed.lines.find(
        (l) => l.planet === planet && l.angle === a,
      );
      if (
        !line ||
        line.points.length < 2 ||
        line.points.some(
          (p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lng),
        )
      )
        throw new Error("Incomplete planetary map");
    }
  const goals = Array.isArray(answers.goals) ? answers.goals : [];
  const ids = [
    ...new Set(
      goals
        .flatMap((g) => GOAL_LINES[g] || [])
        .concat([
          "sun-mc",
          "venus-dc",
          "moon-ic",
          "jupiter-ac",
          "neptune-ic",
          "uranus-ac",
        ]),
    ),
  ].slice(0, 8);
  parsed.featuredLines = ids.map(
    (id) => parsed.lines.find((l) => l.id === id)!,
  );
  const { approximate } = reportBirthTime(answers);
  parsed.cityHighlights = approximate
    ? []
    : CITIES.map(([city, country, latitude, longitude]) => {
        const matches = parsed.featuredLines
          .map((line) => ({
            line,
            distance: lineDistance(latitude, longitude, line),
          }))
          .sort((a, b) => a.distance - b.distance);
        const { line, distance } = matches[0];
        return {
          city,
          country,
          latitude,
          longitude,
          lineId: line.id,
          planet: line.planet,
          angle: line.angle,
          category: line.category,
          distanceKm: distance,
          headline: `${line.planet} ${line.angle} near ${city}`,
          note: line.guidance,
        };
      })
        .filter((c) => c.distanceKm <= 700)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 8);
  return {
    ...parsed,
    version: 1,
    approximate,
    goals,
    name: String(answers.name || "Your personal map"),
    answers,
  };
}
export const goalPractice: Record<string, string> = {
  "Career advancement":
    "Arrange three informational interviews. Compare access to your industry, realistic salaries, working hours and the cost of housing before considering a move.",
  "Romantic connection":
    "Look for recurring social spaces where you enjoy showing up. Notice reciprocal effort and shared values; a planetary line cannot guarantee a relationship.",
  "Family harmony":
    "Discuss school, care, privacy and support needs with everyone affected. Try everyday routines in the destination before making long-term commitments.",
  "Financial prosperity":
    "Build a realistic local budget using verified income, tax and housing information. Treat Jupiter and Venus as reflection themes, never predictions of profit.",
  "Creative inspiration":
    "Spend an afternoon making something in the destination. Compare access to studios, collaborators and quiet working time with the novelty of being away.",
  "Spiritual growth":
    "Try a grounded daily practice and record how you feel. Evaluate teachers, retreats and promises carefully; inspiration should coexist with clear boundaries.",
  "Personal transformation":
    "Name one change you can practice without relocating. If you travel, maintain a support network and a clear plan to return.",
  "Adventure and travel":
    "Choose a short exploratory trip with a flexible itinerary. Check official travel requirements, transport and your budget before booking.",
};
