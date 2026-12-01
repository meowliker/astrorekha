import { CLAUDE_MODEL, CLAUDE_GENERATION_OPTIONS } from "@/lib/ai-models";

import type { NatalPromptData } from "@/lib/astrology-context-types";

import { getErrorMessage } from "@/lib/error-message";
import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { fetchFromAstroEngine } from "@/lib/astro-client";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { logClaudeUsage } from "@/lib/ai-usage-logger";

const anthropic = new Anthropic({
  fetch: globalThis.fetch,
  apiKey: process.env.ANTHROPIC_API_KEY,
});



function getDateKey(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`;
}

import {customerMarket} from "@/lib/customer-market";
import {loadWesternAccountChart} from "@/lib/us-main/western-chart";
import {WESTERN_REPORT_INSTRUCTIONS} from "@/lib/us-main/western-report";
import {WESTERN_CHART_VERSION} from "@/lib/western-zodiac";

const INSIGHTS_PROMPT = `You are an expert Vedic and Western astrologer. Given a user's natal chart and current transits, generate their personalized daily insights.

You MUST respond with ONLY valid JSON (no markdown, no code fences):

{
  "lucky_number": 7,
  "lucky_color": "Blue",
  "lucky_time": "10:00 AM - 12:00 PM",
  "mood": "Optimistic",
  "daily_tip": "One concise, actionable tip for today (1-2 sentences).",
  "dos": ["Short action 1", "Short action 2", "Short action 3"],
  "donts": ["Short avoid 1", "Short avoid 2", "Short avoid 3"]
}

Rules:
- lucky_number: integer 1-99, derived from the user's ruling planet position and current transits
- lucky_color: single color name associated with the dominant planetary energy today (e.g. "Emerald Green" for Mercury, "Gold" for Sun, "Silver" for Moon, "Royal Blue" for Jupiter, "Crimson Red" for Mars, "Rose Pink" for Venus, "Deep Purple" for Saturn)
- lucky_time: IMPORTANT - Calculate based on planetary hours! Each day has different planetary hours based on sunrise. Use the user's ruling planet and current transits to determine the most auspicious 2-hour window. VARY this significantly - do NOT default to "10:00 AM - 12:00 PM". Consider:
  * Sun hours: Good for leadership, vitality (typically mid-morning)
  * Moon hours: Good for emotions, intuition (evening hours)
  * Mars hours: Good for action, courage (early morning or afternoon)
  * Mercury hours: Good for communication, learning (late morning)
  * Jupiter hours: Good for expansion, luck (varies by day)
  * Venus hours: Good for love, creativity (afternoon or evening)
  * Saturn hours: Good for discipline, structure (early morning)
  Examples of varied times: "6:00 AM - 8:00 AM", "8:30 AM - 10:30 AM", "11:00 AM - 1:00 PM", "2:00 PM - 4:00 PM", "4:30 PM - 6:30 PM", "7:00 PM - 9:00 PM"
- mood: one word max (e.g. "Energized", "Reflective", "Passionate")
- daily_tip: Write in PLAIN SIMPLE ENGLISH. NEVER mention planets, transits, houses, dashas, conjunctions, aspects, or any astrological terms. Just give practical, actionable life advice like "Trust your gut on financial decisions today" or "Take a break from screens and spend time outdoors". The tip should feel like advice from a wise friend, NOT an astrologer.
- dos: exactly 3 items, under 8 words each. Plain English, no astrology jargon.
- donts: exactly 3 items, under 8 words each. Plain English, no astrology jargon.
- Use the planetary data to INFORM your insights, but NEVER expose planetary terms in the output. Translate everything into everyday language.`;

const MONTH_MAP: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/**
 * POST /api/cron/generate-daily-insights
 * Pre-generates daily insights (luck, dos/donts, tip) for all active users.
 * Stores in Firestore under daily_insights/{userId} with TTL.
 * Should be called once daily via cron.
 */
export async function POST(request: NextRequest) {
  try {
    const { secret, userId: singleUserId } = await request.json();
    if (secret !== process.env.CRON_SECRET && secret !== process.env.ADMIN_SYNC_SECRET) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!process.env.ANTHROPIC_API_KEY) {
      return NextResponse.json({ error: "AI service not configured" }, { status: 500 });
    }

    const supabase = getSupabaseAdmin();
    const dateKey = getDateKey();
    const results: Record<string, boolean> = {};

    // Get users to generate for
    let userIds: string[] = [];
    if (singleUserId) {
      userIds = [singleUserId];
    } else {
      // Get all active/trialing users
      const { data: activeUsers } = await supabase.from("users")
        .select("id")
        .in("subscription_status", ["active", "trialing"]);
      userIds = (activeUsers || []).map((u) => u.id);
    }

    console.log(`Generating daily insights for ${userIds.length} users`);

    for (const userId of userIds) {
      // Check if already generated today
      const { data: existingInsight } = await supabase.from("daily_insights").select("date, insights").eq("id", userId).single();
      const western = await customerMarket(userId) === "US";
      const westernResult = western ? await loadWesternAccountChart(userId).catch(() => null) : null;
      if(western && !westernResult) { results[userId] = false; continue; }
      if (existingInsight?.date === dateKey && (!western || (existingInsight.insights?._zodiac_system === WESTERN_CHART_VERSION && existingInsight.insights?._birth_chart_id === westernResult?.id))) {
        results[userId] = true;
        continue;
      }

      try {
        // Get user birth data from user_profiles
        const { data: profileData } = await supabase.from("user_profiles").select("*").eq("id", userId).single();
        if (!profileData) {
          results[userId] = false;
          continue;
        }

        const birthYear = profileData.birth_year;
        const birthMonth = profileData.birth_month;
        const birthDay = profileData.birth_day;

        if (!birthYear || !birthMonth || !birthDay) {
          results[userId] = false;
          continue;
        }

        // Parse birth time
        let hour = parseInt(profileData.birth_hour) || 12;
        const minute = parseInt(profileData.birth_minute) || 0;
        const birthPeriod = profileData.birth_period;
        if (birthPeriod) {
          const p = birthPeriod.toUpperCase();
          if (p === "PM" && hour !== 12) hour += 12;
          if (p === "AM" && hour === 12) hour = 0;
        }

        const monthNum = typeof birthMonth === "string" && isNaN(Number(birthMonth))
          ? MONTH_MAP[birthMonth.toLowerCase()] || 1
          : parseInt(birthMonth);

        // Try astro-engine for detailed natal data, but fall back gracefully
        let natalData: NatalPromptData | null = null;
        try {
          natalData = western ? null : await fetchFromAstroEngine("/calculate", {
            year: parseInt(birthYear),
            month: monthNum,
            day: parseInt(birthDay),
            hour,
            minute,
            second: 0,
            place: profileData.birth_place || "New Delhi, India",
          });
        } catch {
          console.log(`Astro engine unavailable for user ${userId}, using zodiac fallback`);
        }

        const bigThree = natalData?.chart?.big_three || {};
        const currentDasha = natalData?.dasha?.current_period || {};
        const transits = natalData?.active_transits || [];

        // Calculate zodiac sign from birth date as fallback
        const ZODIAC_DATES = [
          { sign: "Capricorn", start: [1, 1], end: [1, 19] },
          { sign: "Aquarius", start: [1, 20], end: [2, 18] },
          { sign: "Pisces", start: [2, 19], end: [3, 20] },
          { sign: "Aries", start: [3, 21], end: [4, 19] },
          { sign: "Taurus", start: [4, 20], end: [5, 20] },
          { sign: "Gemini", start: [5, 21], end: [6, 20] },
          { sign: "Cancer", start: [6, 21], end: [7, 22] },
          { sign: "Leo", start: [7, 23], end: [8, 22] },
          { sign: "Virgo", start: [8, 23], end: [9, 22] },
          { sign: "Libra", start: [9, 23], end: [10, 22] },
          { sign: "Scorpio", start: [10, 23], end: [11, 21] },
          { sign: "Sagittarius", start: [11, 22], end: [12, 21] },
          { sign: "Capricorn", start: [12, 22], end: [12, 31] },
        ];
        const d = parseInt(birthDay);
        const sunSign = bigThree.sun?.sign || ZODIAC_DATES.find(z => (monthNum >= z.start[0] && d >= z.start[1]) && (monthNum <= z.end[0] && d <= z.end[1]))?.sign || "Aries";

        // Generate insights with Claude
        let userMessage: string;
        if (natalData) {
          userMessage = `Generate personalized daily insights for this user.

DATE: ${dateKey}

NATAL CHART:
- Sun: ${bigThree.sun?.sign || "Unknown"} at ${bigThree.sun?.degree || "?"}°
- Moon: ${bigThree.moon?.sign || "Unknown"} at ${bigThree.moon?.degree || "?"}°
- Rising: ${bigThree.rising?.sign || "Unknown"} at ${bigThree.rising?.degree || "?"}°

CURRENT DASHA: ${currentDasha.label || "Unknown"}

ACTIVE TRANSITS:
${JSON.stringify(transits.slice(0, 8), null, 2)}

Generate the daily insights JSON now.`;
        } else {
          userMessage = `Generate personalized daily insights for this user.

DATE: ${dateKey}
SUN SIGN: ${sunSign}
BIRTH DATE: ${birthYear}-${String(monthNum).padStart(2, "0")}-${String(d).padStart(2, "0")}
BIRTH PLACE: ${profileData.birth_place || "India"}

Generate the daily insights JSON now.`;
        }

        const response = await anthropic.messages.create({
          ...CLAUDE_GENERATION_OPTIONS,
          max_tokens: 512,
          system: INSIGHTS_PROMPT + (western ? "\n" + WESTERN_REPORT_INSTRUCTIONS : ""),
          messages: [{ role: "user", content: western ? `Generate daily insights JSON for ${dateKey} using natal themes. No current transits are supplied. Chart: ${JSON.stringify(westernResult?.data)}` : userMessage }],
        });

        await logClaudeUsage({
          feature: "daily_insights",
          operation: "generate",
          model: CLAUDE_MODEL,
          userId,
          requestId: response.id,
          usage: response.usage,
          metadata: {
            dateKey,
            usedNatalData: !!natalData,
          },
        });

        const textContent = response.content.find((b) => b.type === "text");
        if (!textContent || textContent.type !== "text") throw new Error("No response");

        let jsonStr = textContent.text.trim();
        if (jsonStr.startsWith("```")) {
          jsonStr = jsonStr.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
        }

        const insightsData = JSON.parse(jsonStr);
        if(western) { insightsData._zodiac_system = WESTERN_CHART_VERSION; insightsData._birth_chart_id = westernResult?.id; }

        // Add metadata
        insightsData.sun_sign = bigThree.sun?.sign || sunSign || "Unknown";
        insightsData.moon_sign = bigThree.moon?.sign || "Unknown";
        insightsData.rising_sign = bigThree.rising?.sign || "Unknown";
        insightsData.current_dasha = currentDasha.label || "Unknown";
        if(westernResult) {
          insightsData.sun_sign = westernResult.data.sun_sign;
          insightsData.moon_sign = westernResult.data.moon_sign || "Birth time needed";
          insightsData.rising_sign = westernResult.data.ascendant || "Birth time needed";
          delete insightsData.current_dasha;
        }

        // Calculate expiry (end of today UTC)
        const expiresAt = new Date();
        expiresAt.setUTCDate(expiresAt.getUTCDate() + 1);
        expiresAt.setUTCHours(0, 0, 0, 0);

        // Store in Supabase — put full response in insights JSONB column
        // and map matching fields to their proper columns
        await supabase.from("daily_insights").upsert({
          id: userId,
          date: dateKey,
          insights: insightsData,
          mood: insightsData.mood || null,
          lucky_numbers: insightsData.lucky_number ? [insightsData.lucky_number] : null,
          lucky_colors: insightsData.lucky_color ? [insightsData.lucky_color] : null,
          affirmation: insightsData.daily_tip || null,
          focus_area: insightsData.sun_sign || null,
          created_at: new Date().toISOString(),
        }, { onConflict: "id" });

        results[userId] = true;

        // Rate limit delay
        await new Promise((r) => setTimeout(r, 500));
      } catch (err) {
        console.error(`Failed insights for ${userId}:`, getErrorMessage(err));
        await logClaudeUsage({
          feature: "daily_insights",
          operation: "generate",
          model: CLAUDE_MODEL,
          userId,
          status: "failed",
          error: err,
          metadata: {
            dateKey,
          },
        });
        results[userId] = false;
      }
    }

    const successCount = Object.values(results).filter(Boolean).length;
    return NextResponse.json({
      success: true,
      message: `Generated insights for ${successCount}/${userIds.length} users`,
      results,
    });
  } catch (error) {
    console.error("Cron generate-daily-insights error:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error) || "Failed" },
      { status: 500 }
    );
  }
}
