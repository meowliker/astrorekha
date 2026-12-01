import { CLAUDE_MODEL, CLAUDE_GENERATION_OPTIONS } from "@/lib/ai-models";

import type { Message } from "@anthropic-ai/sdk/resources/messages";
import type { BirthChartData } from "@/lib/birth-chart-data";
import type { StoredProfile } from "@/lib/stored-profile-types";
import { anthropic } from "@/lib/anthropic";
import { logClaudeUsage } from "@/lib/ai-usage-logger";
import { toPartnerDisplayName } from "@/lib/future-partner-format";
import type { FuturePartnerReportData } from "@/lib/future-partner-report-data";
export type { FuturePartnerReportData } from "@/lib/future-partner-report-data";

const PARTNER_REPORT_MAX_RETRIES = 4;


function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isOverloadedError(error: unknown): boolean {
  const asAny = error as { status?: number; statusCode?: number; response?: { status?: number }; message?: string } | null;
  const status = Number(asAny?.status || asAny?.statusCode || asAny?.response?.status || 0);
  if (status === 429 || status === 529 || status === 503) return true;

  const message = String(asAny?.message || "").toLowerCase();
  return (
    message.includes("overloaded_error") ||
    message.includes("overloaded") ||
    message.includes("rate limit") ||
    message.includes("too many requests") ||
    message.includes("529")
  );
}

function toPlainSign(value: unknown): string {
  if (!value) return "—";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "—";

    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed?.name === "string" && parsed.name.trim()) {
          return parsed.name.trim();
        }
      } catch {
        // ignore json parse errors
      }
    }

    return trimmed;
  }

  if (typeof value === "object" && value !== null) {
    const asRecord = value as Record<string, unknown>;
    if (typeof asRecord.name === "string" && asRecord.name.trim()) {
      return asRecord.name.trim();
    }
  }

  return "—";
}

function extractText(response: Message): string {
  const firstText = Array.isArray(response?.content)
    ? response.content.find((chunk) => chunk?.type === "text" && typeof chunk?.text === "string")
    : null;

  return firstText?.type === "text" ? firstText.text.trim() : "";
}

function stripMarkdownFences(input: string): string {
  return input.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
}

function parseReportJson(raw: string): FuturePartnerReportData {
  const cleaned = stripMarkdownFences(raw);

  const parseCandidates = [cleaned];
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (jsonMatch?.[0] && jsonMatch[0] !== cleaned) {
    parseCandidates.push(jsonMatch[0]);
  }

  let parsed: Record<string, unknown> | null = null;
  for (const candidate of parseCandidates) {
    try {
      parsed = JSON.parse(candidate);
      break;
    } catch {
      // try next candidate
    }
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Could not parse future partner report JSON");
  }

  const requireText = (value: unknown, fieldName: string): string => {
    const normalized = String(value || "").trim();
    if (!normalized) {
      throw new Error(`Missing required future partner report field: ${fieldName}`);
    }
    return normalized;
  };

  const strengths = Array.isArray(parsed.strengths)
    ? parsed.strengths.map((v: unknown) => String(v).trim()).filter(Boolean)
    : [];

  const growthAreas = Array.isArray(parsed.growthAreas)
    ? parsed.growthAreas.map((v: unknown) => String(v).trim()).filter(Boolean)
    : [];

  const scoreRaw = Number(parsed.compatibilityScore);
  const compatibilityScore = Number.isFinite(scoreRaw)
    ? Math.max(0, Math.min(100, Math.round(scoreRaw)))
    : 72;

  const partnerName = toPartnerDisplayName(requireText(parsed.partnerName, "partnerName"));
  const marriageYear = requireText(parsed.marriageYear, "marriageYear");
  const partnerAgeAtMarriage = requireText(parsed.partnerAgeAtMarriage, "partnerAgeAtMarriage");
  const relationshipTheme = requireText(parsed.relationshipTheme, "relationshipTheme");
  const compatibilitySummary = requireText(parsed.compatibilitySummary, "compatibilitySummary");
  const marriageOutlook = requireText(parsed.marriageOutlook, "marriageOutlook");
  const guidance = requireText(parsed.guidance, "guidance");

  if (strengths.length === 0) {
    throw new Error("Missing required future partner report field: strengths");
  }

  if (growthAreas.length === 0) {
    throw new Error("Missing required future partner report field: growthAreas");
  }

  return {
    partnerName,
    marriageYear,
    partnerAgeAtMarriage,
    relationshipTheme,
    compatibilityScore,
    compatibilitySummary,
    marriageOutlook,
    strengths: strengths.slice(0, 4),
    growthAreas: growthAreas.slice(0, 4),
    guidance,
  };
}

function firstKnownValue(values: unknown[]): string {
  for (const value of values) {
    const normalized = toPlainSign(value);
    if (normalized !== "—") return normalized;
  }
  return "—";
}

export async function generateFuturePartnerReport({
  user,
  userProfile,
  chartData,
  western = false,
  usageLogContext,
}: {
  user: StoredProfile;
  userProfile: StoredProfile | null;
  chartData: BirthChartData | null;
  western?: boolean;
  usageLogContext?: {
    userId?: string | null;
    reportId?: string | null;
  };
}): Promise<FuturePartnerReportData> {
  const name = String(user?.name || userProfile?.name || "friend").trim() || "friend";

  const sunSign = firstKnownValue(western ? [chartData?.sun_sign] : [chartData?.sun_sign, user?.sun_sign, userProfile?.sun_sign]);

  const moonSign = firstKnownValue(western ? [chartData?.moon_sign] : [chartData?.moon_sign, user?.moon_sign, userProfile?.moon_sign]);

  const ascendant = firstKnownValue(western ? [chartData?.ascendant] : [
    chartData?.lagna,
    chartData?.ascendant,
    user?.ascendant_sign,
    userProfile?.ascendant_sign,
  ]);

  const birthYear = String(
    user?.birth_year ||
      userProfile?.birth_year ||
      chartData?.birth_year ||
      "—"
  ).trim();

  const relationshipStatus =
    String(user?.relationship_status || userProfile?.relationship_status || "").trim() || "not specified";

  const userGender = String(user?.gender || userProfile?.gender || "").trim() || "not specified";

  const prompt = `You are an experienced ${western ? "Western tropical astrologer for a US audience. Use only supplied tropical signs. Do not guess missing Moon or Ascendant, or use sidereal signs, dashas or nakshatras" : "Vedic astrologer for an Indian audience"}.

Generate one concise, realistic marriage prediction as JSON only.

User details:
- Name: ${name}
- Gender: ${userGender}
- Relationship status: ${relationshipStatus}
- Birth year: ${birthYear}
- Sun sign: ${sunSign}
- Moon sign: ${moonSign}
- Ascendant: ${ascendant}

Strict requirements:
1. Return VALID JSON only. No markdown, no explanation.
2. Output keys exactly:
{
  "partnerName": "one plausible ${western ? "first name suited to a US audience" : "Indian first name, formatted like Aarav"} only",
  "marriageYear": "YYYY",
  "partnerAgeAtMarriage": "number",
  "relationshipTheme": "short phrase",
  "compatibilityScore": 0-100,
  "compatibilitySummary": "2-3 sentences",
  "marriageOutlook": "2-3 sentences",
  "strengths": ["point", "point", "point"],
  "growthAreas": ["point", "point"],
  "guidance": "2-3 sentences"
}
3. Use one plausible future partner first name only. Do not include a surname, last initial, or initials-only output.
4. Match the partner name to the user's stated gender and likely relationship context: if the user is female, use a masculine ${western ? "" : "Indian "}first name; if the user is male, use a feminine ${western ? "" : "Indian "}first name; if gender is not specified, use a neutral/plausible ${western ? "" : "Indian "}first name.
5. Keep tone warm and practical. This is an entertainment-style astrological insight.
6. Do not include uncertainty language like "cannot predict".`;

  let lastError: unknown = null;

  for (let attempt = 1; attempt <= PARTNER_REPORT_MAX_RETRIES; attempt += 1) {
    try {
      const response = await anthropic.messages.create({
        ...CLAUDE_GENERATION_OPTIONS,
        max_tokens: 900,
        system:
          "You are a precise JSON generator. Always output strict JSON with the requested keys and valid JSON syntax.",
        messages: [{ role: "user", content: prompt }],
      });

      await logClaudeUsage({
        feature: "future_partner_report",
        operation: "generate",
        model: CLAUDE_MODEL,
        userId: usageLogContext?.userId,
        requestId: response.id,
        usage: response.usage,
        metadata: {
          reportId: usageLogContext?.reportId || null,
          attempt,
        },
      });

      const text = extractText(response);
      return parseReportJson(text);
    } catch (error) {
      lastError = error;

      await logClaudeUsage({
        feature: "future_partner_report",
        operation: "generate",
        model: CLAUDE_MODEL,
        userId: usageLogContext?.userId,
        status: "failed",
        error,
        metadata: {
          reportId: usageLogContext?.reportId || null,
          attempt,
        },
      });

      if (!isOverloadedError(error) || attempt === PARTNER_REPORT_MAX_RETRIES) {
        throw error;
      }

      // Exponential-ish backoff for transient provider overload/rate-limit.
      const delayMs = attempt * 1500;
      await sleep(delayMs);
    }
  }

  throw lastError || new Error("Unable to generate future partner report");
}
