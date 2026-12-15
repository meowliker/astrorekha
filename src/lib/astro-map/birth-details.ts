import { type Answers } from "./catalog";

export type BirthDetails = {
  fullName?: string;
  birthPlace: string;
  birthDate: string;
  birthTime: string;
  unknownTime: boolean;
};

/** This shape contains report inputs only; never payment, email or attribution fields. */
export function parseBirthDetails(value: unknown, now = new Date(), requireName = true): BirthDetails | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.birthPlace !== "string" || typeof input.birthDate !== "string" || typeof input.unknownTime !== "boolean") return null;
  const fullName = typeof input.fullName === "string" ? input.fullName.trim().replace(/\s+/g, " ") : "";
  if ((requireName || input.fullName !== undefined) && (fullName.length < 2 || fullName.length > 120 || /[<>\u0000-\u001f\u007f]/.test(String(input.fullName)))) return null;
  const birthPlace = input.birthPlace.trim().replace(/\s+/g, " ");
  if (birthPlace.length < 3 || birthPlace.length > 240 || /[<>\u0000-\u001f\u007f]/.test(input.birthPlace)) return null;
  const birthDate = input.birthDate;
  const date = new Date(`${birthDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== birthDate || date.getUTCFullYear() < 1900) return null;
  const adult = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
  if (date > adult) return null;
  if (!input.unknownTime && (typeof input.birthTime !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.birthTime))) return null;
  return { ...(fullName ? { fullName } : {}), birthPlace, birthDate, birthTime: input.unknownTime ? (!requireName && typeof input.birthTime === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.birthTime) ? input.birthTime : "00:30") : input.birthTime as string, unknownTime: input.unknownTime };
}

export type BirthDetailsOrder = {
  answers: Answers;
  birth_details_required?: boolean;
  birth_details?: BirthDetails | null;
  birth_details_confirmed_at?: string | null;
};
export function needsBirthDetails(order: BirthDetailsOrder) {
  return order.birth_details_required === true && !order.birth_details_confirmed_at;
}
export function confirmedReportAnswers(order: BirthDetailsOrder): Answers {
  if (needsBirthDetails(order)) throw new Error("Birth details have not been confirmed");
  if (!order.birth_details_confirmed_at) return order.answers; // Previously fulfilled orders keep their original inputs.
  const details = parseBirthDetails(order.birth_details, new Date(), false);
  if (!details) throw new Error("Birth details are invalid");
  return { ...order.answers, ...(details.fullName ? { name: details.fullName } : {}), birthDate: details.birthDate, birthPlace: details.birthPlace, birthTime: details.birthTime, birthTimeUnknown: details.unknownTime ? "true" : "false" };
}
export function birthDetailsDraft(order: BirthDetailsOrder) {
  if (order.birth_details_confirmed_at && order.birth_details) return order.birth_details;
  const time = order.answers.birthTime;
  return {
    fullName: typeof order.answers.name === "string" ? order.answers.name : "",
    birthPlace: String(order.answers.birthPlace || ""),
    birthDate: String(order.answers.birthDate || ""),
    birthTime: typeof time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : "00:30",
    unknownTime: !(typeof time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)),
  };
}

/** Typed local time; accepts explicit AM/PM or unambiguous 24-hour notation. */
export function parseTypedBirthTime(value: string): string | null {
  const match = /^\s*(\d{1,2}):(\d{2})\s*([ap]m)?\s*$/i.exec(value);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]), period = match[3]?.toUpperCase();
  if (minute > 59 || (period ? hour < 1 || hour > 12 : hour > 23)) return null;
  if (period) hour = hour % 12 + (period === "PM" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
export function typedBirthTime(value: string): string {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return value;
  const [hour, minute] = value.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}
export function deliveryTimeLabel(value: string): string {
  return new Date(value).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York", timeZoneName: "short" });
}
