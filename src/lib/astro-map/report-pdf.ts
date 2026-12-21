import { jsPDF } from "jspdf";
import crypto from "node:crypto";
import sharp from "sharp";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import { MAP_PLANETS, goalPractice, type MapReport } from "./report";
import type { AstrocartographyLine } from "../astrocartography-report";
const ascii = (v: string) =>
  v
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, " - ")
    .replace(/[^\x20-\x7e\n]/g, "");
function path(points: number[][]) {
  let previous = points[0][0];
  const unwrapped = points.map((p) => {
    let lng = p[0];
    while (lng - previous > 180) lng -= 360;
    while (lng - previous < -180) lng += 360;
    previous = lng;
    return [lng, p[1]];
  });
  return unwrapped
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${((p[0] + 180) * 3).toFixed(1)},${((90 - p[1]) * 3).toFixed(1)}`,
    )
    .join(" ");
}
export async function mapImage(
  lines: AstrocartographyLine[],
  cities: MapReport["cityHighlights"],
  atlasLabels: boolean | "key" = false,
) {
  const countries = feature(
    world as unknown as Topology<{ countries: GeometryCollection }>,
    world.objects.countries as unknown as GeometryCollection,
  );
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="540" viewBox="0 0 1080 540"><rect width="1080" height="540" fill="#141324"/>';
  for (const f of countries.features) {
    const geometry = f.geometry;
    const polygons =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.type === "MultiPolygon"
          ? geometry.coordinates
          : [];
    for (const polygon of polygons)
      for (const shift of [-1080, 0, 1080])
        svg += `<path transform="translate(${shift},0)" d="${polygon.map((r) => path(r) + "Z").join(" ")}" fill="#383345" stroke="#62556e" stroke-width=".6"/>`;
  }
  for (let lon = -150; lon <= 150; lon += 30)
    svg += `<path d="M${(lon + 180) * 3},0v540" stroke="#ffffff" stroke-opacity=".07"/>`;
  for (let lat = -60; lat <= 60; lat += 30)
    svg += `<path d="M0,${(90 - lat) * 3}h1080" stroke="#ffffff" stroke-opacity=".07"/>`;
  for (const line of lines) {
    let d = "";
    line.points.forEach((p, i) => {
      const prev = line.points[i - 1];
      d += `${!prev || Math.abs(prev.lng - p.lng) > 180 ? "M" : "L"}${((p.lng + 180) * 3).toFixed(1)},${((90 - p.lat) * 3).toFixed(1)} `;
    });
    svg += `<path d="${d}" fill="none" stroke="${line.color}" stroke-width="2.5" ${atlasLabels ? `stroke-dasharray="${({AC:"5 4",DC:"14 4 3 4",MC:"",IC:"10 6"})[line.angle]}"` : ""} opacity=".9"/>`;
    if (atlasLabels === true) {
      const target = 55 - lines.indexOf(line) * 12;
      const point = line.points.reduce((best, p) => Math.abs(p.lat-target)<Math.abs(best.lat-target)?p:best);
      const x=Math.max(4,Math.min(975,(point.lng+180)*3+5)), y=Math.max(15,Math.min(525,(90-point.lat)*3));
      svg += `<rect x="${x}" y="${y-12}" width="99" height="18" rx="3" fill="#141324" fill-opacity=".94"/><text x="${x+5}" y="${y+1}" font-family="Arial" font-size="12" fill="#F5F3FF">${line.planet} ${line.angle}</text>`;
    }
  }
  cities.forEach((c, i) => {
    const x = (c.longitude + 180) * 3,
      y = (90 - c.latitude) * 3;
    svg += `<circle cx="${x}" cy="${y}" r="9" fill="#F5F3FF"/><text x="${x}" y="${y + 3.7}" text-anchor="middle" font-family="Arial" font-size="11" font-weight="bold" fill="#111018">${i + 1}</text>`;
  });
  svg += "</svg>";
  return sharp(Buffer.from(svg)).png().toBuffer();
}
export async function renderMapReport(report: MapReport, orderId: string) {
  if (
    report.version !== 1 ||
    report.lines.length < 40 ||
    !report.name ||
    !report.birthData ||
    report.featuredLines.length < 4
  )
    throw new Error("Report content validation failed");
  const doc = new jsPDF({ compress: true }),
    name = ascii(report.name) || "Your personal map";
  doc.setCreationDate(new Date(report.generatedAt));
  doc.setFileId(
    crypto
      .createHash("sha256")
      .update(orderId + report.generatedAt)
      .digest("hex")
      .slice(0, 32),
  );
  doc.setProperties({
    title: "Your AstroRekha Astro Map",
    author: "AstroRekha",
    subject: "Personalized astrocartography report",
  });
  let y = 0;
  function page(kicker: string, title: string) {
    if (y) doc.addPage();
    doc.setFillColor("#07060A");
    doc.rect(0, 0, 210, 297, "F");
    doc.setTextColor("#D4AF37");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("ASTROREKHA / ASTRO MAP", 18, 18);
    doc.setDrawColor("#342936");
    doc.line(18, 24, 192, 24);
    doc.setFontSize(9);
    doc.setTextColor("#A1A1AA");
    doc.text(ascii(kicker.toUpperCase()), 18, 36);
    doc.setFontSize(26);
    doc.setFont("helvetica", "bold");
    doc.setTextColor("#F5F3FF");
    const rows = doc.splitTextToSize(ascii(title), 174);
    doc.text(rows, 18, 51);
    y = 53 + rows.length * 10;
  }
  function text(value: string, size = 11, color = "#D9D3E2") {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
    const rows = doc.splitTextToSize(ascii(value), 174) as string[];
    for (const row of rows) {
      if (y > 264) {
        page("Continued", "Your personal map");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(size);
        doc.setTextColor(color);
      }
      doc.text(row, 18, y);
      y += size * 0.5;
    }
    y += 5;
  }
  function heading(value: string) {
    if (y > 239) page("Continued", "Your personal map");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor("#D4AF37");
    doc.text(ascii(value), 18, y);
    y += 9;
  }
  const b = report.birthData;
  const defaultTime = `${b.hour % 12 || 12}:${String(b.minute).padStart(2, "0")} ${b.hour >= 12 ? "PM" : "AM"}`;
  page("A world of possibilities", `${name},\nfind your place.`);
  text("YOUR PERSONALIZED ASTROCARTOGRAPHY REPORT", 11, "#D4AF37");
  const overview = await mapImage(report.featuredLines, report.cityHighlights);
  doc.addImage(new Uint8Array(overview), "PNG", 18, y, 174, 87);
  y += 98;
  text(
    `Born ${b.year}-${String(b.month).padStart(2, "0")}-${String(b.day).padStart(2, "0")} | ${ascii(b.place)}`,
  );
  text(
    report.approximate
      ? `Birth time unknown: exploratory ${defaultTime} chart. Precise locations cannot be inferred.`
      : `Local birth time: ${String(b.hour).padStart(2, "0")}:${String(b.minute).padStart(2, "0")} | UTC${b.timezone >= 0 ? "+" : ""}${b.timezone}`,
  );
  text(`Your priorities: ${report.goals.join(", ")}.`, 11, "#D4AF37");
  text(
    "Calculated from your birth details. Interpreted through traditional astrological symbolism, with practical prompts for the life you want to build.",
    10,
  );
  page("01 / Your foundation", "How to read your map");
  text(
    "Astrocartography maps the places where planets were rising, setting, overhead or beneath the Earth at your birth. A line describes a symbolic theme to explore; it does not predict what will happen in a city.",
  );
  for (const [title, body] of [
    [
      "AC / Ascendant",
      "Rising lines concern identity, first impressions and the way you begin. Ask: which parts of myself do I want to express here?",
    ],
    [
      "DC / Descendant",
      "Setting lines concern relationships, collaboration and the qualities reflected by others. Ask: what patterns do I bring into partnership?",
    ],
    [
      "MC / Midheaven",
      "Overhead lines concern public life, vocation and visibility. Ask: what contribution do I want to make here?",
    ],
    [
      "IC / Imum Coeli",
      "Underfoot lines concern roots, private life and belonging. Ask: what helps me feel supported when nobody is watching?",
    ],
  ]) {
    heading(title);
    text(body);
  }
  heading("Accuracy and perspective");
  text(
    report.approximate
      ? `No birth time was provided. We used ${defaultTime} at your birthplace only to illustrate the method. A different time can shift the lines substantially. City rankings have been omitted; do not use this map for location decisions. Retrieve a birth record if you want a time-specific reading.`
      : "The map uses your supplied local birth time, resolved birthplace coordinates and historical UTC offset. Errors in birth time can move lines significantly (roughly 1 degree of longitude per 4 minutes). Verify the information on the cover before using this reading.",
  );
  text(
    "Astrology is a reflective tradition, not a scientifically validated way to predict relationships, income or relocation outcomes. The map does not include parans, relocated houses or transits.",
    9,
    "#A1A1AA",
  );
  page(
    "02 / The world view",
    report.approximate
      ? "Your illustrative map"
      : "Your selected planetary lines",
  );
  doc.addImage(new Uint8Array(overview), "PNG", 18, y, 174, 87);
  y += 97;
  report.featuredLines.forEach((line) => {
    doc.setFillColor(line.color);
    doc.rect(18, y - 3, 8, 2, "F");
    doc.setFontSize(10);
    doc.setTextColor("#F5F3FF");
    doc.text(`${line.planet} ${line.angle} / ${ascii(line.angleLabel)}`, 30, y);
    y += 8;
  });
  y += 4;
  text(
    "The flat map uses a latitude/longitude projection. Lines stop at the date line and polar limits; these breaks are geographical, not missing influences. The selected lines follow the priorities you chose in your quiz. All ten planets are covered in the guide that follows.",
    10,
  );
  if (!report.approximate)
    text(
      "Numbered cities are a shortlist from 28 sample destinations, not an exhaustive ranking of the world. Distances are approximate shortest distances to the provider's sampled line segments; nearby lines are not guarantees of a good fit.",
      10,
    );
  else
    text(
      "ILLUSTRATIVE ONLY: these are default-time positions, not confirmed lines for your birth moment.",
      11,
      "#D4AF37",
    );
  page("03 / Your intentions", "What matters to you");
  text(
    `You described your current place as "${report.answers.currentFeeling}" and your preferred lifestyle as "${report.answers.lifestyle}". Use these preferences alongside the map, since a location must fit your daily life as well as your imagination.`,
  );
  for (const goal of report.goals) {
    heading(goal);
    text(
      goalPractice[goal] ||
        "Keep a journal of what this priority means in your everyday life.",
    );
  }
  heading("Your practical anchor");
  text(
    `You said that "${report.answers.staying}" is part of what keeps you where you are. Give this constraint a place in your plan. An exploratory trip or a change to your current routine can be as useful as relocation.`,
  );
  text(
    `For work, your starting point is "${report.answers.career}". Compare destinations against your real needs for community, resources and stability. Your quiz preferences guide emphasis; your birth details determine the planetary lines.`,
    10,
  );
  if (report.approximate) {
    page("04 / Location exploration", "Explore without false precision");
    text(
      "Because your birth time is unknown, this report intentionally does not name your best cities or calculate a personal city ranking. Default-time lines are examples of how the system works, not recommendations for where you should move.",
    );
    heading("Build your own shortlist");
    text(
      `Start with three places that support ${report.goals.join(", ").toLowerCase()}. Compare housing, community, work and travel access. Keep those findings separate from the illustrative map.`,
    );
    heading("Recover a more accurate time");
    text(
      "Check a birth certificate, hospital record or family record. Keep the original local clock time and birthplace; do not manually adjust it to UTC. If you find a corrected time, contact team@astrorekha.com with your order reference.",
    );
    heading("Use the planetary guide");
    text(
      "The next pages explain the symbolism of each planet and angle. You can use their reflection prompts anywhere, even without an exact birth time.",
    );
  } else if (!report.cityHighlights.length) {
    page("04 / Location exploration", "A broader search");
    text(
      "None of the 28 sample cities falls within 700 km of your selected lines. This is not a negative result: your world map covers many other locations. Use the colored lines to choose places for further investigation rather than forcing a recommendation from this limited sample.",
    );
  } else {
    for (let i = 0; i < report.cityHighlights.length; i += 2) {
      page("04 / Your location shortlist", `Places to explore / ${i / 2 + 1}`);
      for (const city of report.cityHighlights.slice(i, i + 2)) {
        const line = report.lines.find((l) => l.id === city.lineId)!;
        heading(
          `${report.cityHighlights.indexOf(city) + 1}. ${city.city}, ${city.country}`,
        );
        text(
          `${city.planet} ${city.angle} | Approximately ${city.distanceKm} km from this line`,
          10,
          "#D4AF37",
        );
        text(line.summary);
        text(line.guidance);
        text(
          `Try this: spend time in ordinary neighborhoods in ${city.city}, not only visitor areas. Note whether your daily routines, relationships and the goal of ${line.category} feel supported. Compare those observations with cost, access and community before deciding.`,
          10,
        );
        y += 5;
      }
    }
  }
  for (let i = 0; i < MAP_PLANETS.length; i += 2) {
    page(
      "05 / The planetary guide",
      `${MAP_PLANETS[i]} & ${MAP_PLANETS[i + 1]}`,
    );
    for (const planet of MAP_PLANETS.slice(i, i + 2)) {
      const selected =
        report.featuredLines.find((l) => l.planet === planet) ||
        report.lines.find((l) => l.planet === planet && l.angle === "AC")!;
      heading(`${planet} / ${selected.angleLabel}`);
      text(selected.summary);
      text(selected.guidance);
      const mc = report.lines.find(
          (l) => l.planet === planet && l.angle === "MC",
        )!,
        ic = report.lines.find((l) => l.planet === planet && l.angle === "IC")!;
      text(
        report.approximate
          ? `${planet} positions shown on your default-time chart are illustrative. The same planet can express differently through identity (AC), partnership (DC), vocation (MC) and home (IC).`
          : `Your ${planet} MC meridian is near ${mc.points[0].lng.toFixed(1)} degrees longitude; the IC meridian is near ${ic.points[0].lng.toFixed(1)} degrees. AC and DC curves change longitude with latitude. These positions come from your calculated birth map.`,
        10,
        "#A1A1AA",
      );
      y += 7;
    }
  }
  page("06 / Put it into practice", "Your next 30 days");
  for (const [title, body] of [
    [
      "Week 1 / Define a good day",
      `Write down what ${report.goals[0]?.toLowerCase() || "fulfillment"} looks like in an ordinary week. Include your needs for work, rest, connection and personal space.`,
    ],
    [
      "Week 2 / Compare three places",
      "Create a simple comparison of housing, work, transport, community, climate and access to people you care about. Use current local information and official travel guidance.",
    ],
    [
      "Week 3 / Test one possibility",
      "If practical, arrange a short visit. Otherwise, speak with residents, join a local community online or change one part of your current routine. Notice what is sustainable after the novelty wears off.",
    ],
    [
      "Week 4 / Reflect and decide",
      "Keep what you learned and release what did not fit. A map can start a conversation with yourself; your lived experience, responsibilities and choices should lead the decision.",
    ],
  ]) {
    heading(title);
    text(body);
  }
  text(
    "Your report is generated automatically from the birth details and preferences saved with this order. The map calculation, report completeness, PDF size and stored-file checksum are validated before email delivery.",
    10,
  );
  text(
    `Questions or corrected birth information? Email team@astrorekha.com and include ${orderId}.`,
    10,
    "#D4AF37",
  );
  const pages = doc.getNumberOfPages();
  if (pages < 10 || pages > 24)
    throw new Error("Report layout validation failed");
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor("#342936");
    doc.line(18, 276, 192, 276);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor("#A1A1AA");
    doc.text(
      report.approximate
        ? "UNKNOWN BIRTH TIME / ILLUSTRATIVE NOON CHART"
        : "PERSONAL & CONFIDENTIAL / ASTROREKHA",
      18,
      283,
    );
    doc.text(`${i} / ${pages}`, 192, 283, { align: "right" });
  }
  const buffer = Buffer.from(doc.output("arraybuffer"));
  if (
    buffer.length < 5000 ||
    buffer.length > 3145728 ||
    buffer.toString("ascii", 0, 5) !== "%PDF-"
  )
    throw new Error("Report PDF validation failed");
  return buffer;
}
