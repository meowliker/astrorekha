export const DEFAULT_US_PLACE = "New York, NY, United States";

function readGeoHeader(headers: Headers, name: string) {
  const raw = headers.get(name);
  if (!raw || raw.length > 600) return "";
  try {
    const decoded = decodeURIComponent(raw).trim();
    return decoded.length <= 150 && !/[\u0000-\u001f\u007f]/.test(decoded) ? decoded : "";
  } catch {
    return "";
  }
}

/** City-level hosting metadata only; never infer a birthplace from precise coordinates. */
export function suggestedBirthPlace(headers: Headers) {
  const city = readGeoHeader(headers, "x-vercel-ip-city");
  const countryCode = readGeoHeader(headers, "x-vercel-ip-country").toUpperCase();
  const region = readGeoHeader(headers, "x-vercel-ip-country-region");
  if (city && /^[A-Z]{2}$/.test(countryCode) && countryCode !== "ZZ") {
    const country = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(countryCode);
    if (country) {
      return { place: [city, region, country].filter(Boolean).join(", "), source: "detected" as const };
    }
  }
  return { place: DEFAULT_US_PLACE, source: "fallback" as const };
}
