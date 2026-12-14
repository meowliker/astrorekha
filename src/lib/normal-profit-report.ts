import { withPlatformFees } from "@/lib/platform-fee-response";
import { readSuperProfileFinance, SUPERPROFILE_REPORTING_NOTE } from "./superprofile-finance";
import { withTopUpCharges } from "./profit-topup-response";
import { dueProfitDates, incompleteProfitSnapshot } from "./profit-completion";
import { googleProfitResponse } from "@/lib/google-profit-sheet";
import { scopeNormalMetaCredentials, normalCampaignFilter } from "@/lib/normal-meta-campaigns";
import { readGoogleSpend, googleSpendForDay, googleSpendBoundsForDay } from "@/lib/google-ads-reporting";
import { profitFinancialBounds } from "@/lib/profit-financial-bounds";
import {withAdminAccess} from "@/lib/admin-access";
import { parseAdSource } from "@/lib/admin-acquisition";
import { readAdSourceFinance } from "@/lib/admin-source-finance";
import { isSoulmateTransaction } from "@/lib/soulmate-orders";
import { NextRequest, NextResponse, after } from "next/server";
import { cachedProfitReport, invalidateProfitReports, profitReportCacheKey } from "@/lib/profit-report-cache";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyPayUEvent } from "@/lib/finance-events";
import { getPayUTransactions } from "@/lib/payu-api";
import type { PayUTransaction } from "@/lib/payu-api";
import { parentPaymentId, purchaseMetadata } from "@/lib/payu-purchase-metadata";
import type { SavedPurchaseMetadata } from "@/lib/payu-purchase-metadata";
import { getMetaAccountCredentialsForRange, getMetaAccountCredentialsFromSettings, getMetaAccountWindowForRequest, normalizeMetaAdAccountsSettings } from "@/lib/meta-ad-accounts";
import type { AccountBalanceSummary, AccountSpendBreakdown, IndianAdAccountSpend, ProfitSheetGstBreakdown } from "@/lib/profit-sheet-types";
import { calculateProfitSheetGst, orderSalesGstPaise, directIndianSpend, indianAdGstApplies } from "@/lib/profit-sheet-gst";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 300;

const APP_LAUNCH_DATE = "2026-03-13";
const GST_RATE_CHANGE_DATE = "2026-10-01";
const LEGACY_GST_RATE = 0.05;
const CURRENT_GST_RATE = 0.18;
type ProfitSheetDayMode = "business_1130_ist" | "calendar_ist";
const BUSINESS_DAY_MODE: ProfitSheetDayMode = "business_1130_ist";
const CALENDAR_DAY_MODE: ProfitSheetDayMode = "calendar_ist";

// Meta API
const META_API_VERSION = "v21.0";
const META_BASE_URL = `https://graph.facebook.com/${META_API_VERSION}`;

interface ProfitSheetRow {
  date: string;
  day: string;
  revenue: number;
  grossRevenue?: number;
  refundAmount?: number;
  gst: number;
  salesGstPaise?: number;
  gstBreakdown?: ProfitSheetGstBreakdown;
  adsCostUSD: number;
  adsCostINR: number;
  netRevenue: number;
  profitPercent: number;
  roas: number;
  bundleRevenue: number;
  transactionCount: number;
  bundlePurchases: number;
  salesCount?: number;
  refundCount?: number;
  accountBalance?: AccountBalanceSummary;
  spendUnavailable?: boolean;
  reportingTimeNote?: string;
}

interface DailyMetaSpend {
  usd: number;
  inr: number;
  indianSpendInr?: number;
  indianAccounts?: IndianAdAccountSpend[];
}

interface SyncedPaymentRow {
  id: string;
  payu_txn_id: string;
  payu_payment_id: string | null;
  type: string;
  bundle_id: string | null;
  feature: string | null;
  coins: number | null;
  customer_email: string | null;
  amount: number;
  currency: "INR";
  payment_status: string;
  fulfilled_at: string | null;
  created_at: string;
}

function normalizePurchaseType(value: string | null | undefined): string {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized || "bundle";
}

function isBundlePurchaseType(value: string | null | undefined): boolean {
  const normalized = normalizePurchaseType(value);
  return normalized === "bundle" || normalized === "bundle_payment";
}

function parsePayUAddedOnToIso(addedon?: string): string | null {
  if (!addedon) return null;
  const dt = new Date(addedon.replace(" ", "T") + "+05:30");
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

function resolvePayUAmountToPaise(txn: PayUTransaction): number {
  const grossAmount = Math.abs(Number.parseFloat(String(txn.amount || "0")));
  const transactionFee = Math.abs(Number.parseFloat(String(txn.transaction_fee || "0")));
  const netAmount = Math.abs(Number.parseFloat(String(txn.net_amount_debit || "0")));
  const resolved = grossAmount > 0 ? grossAmount : transactionFee > 0 ? transactionFee : netAmount;
  return Number.isFinite(resolved) && resolved > 0 ? Math.round(resolved * 100) : 0;
}

function normalizePaymentStatus(status?: string): string {
  const normalized = String(status || "").trim().toLowerCase();
  if (normalized === "success" || normalized === "captured" || normalized === "settled" || normalized === "paid") {
    return "paid";
  }
  return normalized || "created";
}

function paymentStatusPriority(status: string): number {
  if (status === "paid") return 3;
  if (status.includes("refund") || status.includes("chargeback") || status.includes("reversal")) return 2;
  if (status === "created" || status === "pending" || status === "in progress") return 1;
  return 0;
}

function stablePaymentEventId(txn: PayUTransaction): string | null {
  const txnid = String(txn.txnid || "").trim();
  if (!txnid) return null;

  const financial = classifyPayUEvent(txn as unknown as Record<string, unknown>);
  if (financial.kind !== "refund") {
    return txnid.startsWith("pay_") ? txnid : `pay_${txnid}`;
  }

  const refundKey = [
    txnid,
    txn.mihpayid || txn.id || "",
    txn.amount || "",
    txn.addedon || "",
    txn.field9 || "",
    txn.unmappedstatus || "",
  ]
    .join("_")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .slice(0, 180);

  return `pay_refund_${refundKey}`;
}

async function loadSavedPurchases(supabase: SupabaseClient, transactions: PayUTransaction[]): Promise<Map<string, SavedPurchaseMetadata>> {
  const ids = Array.from(new Set(transactions.map(parentPaymentId).filter((id): id is string => !!id)));
  const saved = new Map<string, SavedPurchaseMetadata>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("payments")
      .select("id,type,bundle_id,feature,coins,customer_email,amount,gst_amount,gst_rate,tax_mode")
      .in("id", ids.slice(i, i + 200));
    if (error) throw new Error(`Unable to read saved purchase types: ${error.message}`);
    for (const row of (data || []) as SavedPurchaseMetadata[]) saved.set(row.id, row);
  }
  return saved;
}

function buildSyncedPaymentRows(transactions: PayUTransaction[], savedPurchases: Map<string, SavedPurchaseMetadata>): SyncedPaymentRow[] {
  const rowsById = new Map<string, SyncedPaymentRow>();

  for (const txn of transactions) {
    const txnid = String(txn.txnid || "").trim();
    const id = stablePaymentEventId(txn);
    const createdAt = parsePayUAddedOnToIso(txn.addedon);
    const amount = resolvePayUAmountToPaise(txn);
    if (!txnid || !id || !createdAt || amount <= 0) continue;

    const paymentStatus = normalizePaymentStatus(txn.status);
    const saved = savedPurchases.get(parentPaymentId(txn) || "");
    const product = purchaseMetadata(txn, saved);
    const row: SyncedPaymentRow = {
      id,
      payu_txn_id: txnid,
      payu_payment_id: String(txn.mihpayid || txn.id || "").trim() || null,
      ...product,
      customer_email: saved?.customer_email || String(txn.email || "").trim().toLowerCase() || null,
      amount,
      currency: "INR",
      payment_status: paymentStatus,
      fulfilled_at: paymentStatus === "paid" ? createdAt : null,
      created_at: createdAt,
    };

    const existing = rowsById.get(id);
    if (!existing || paymentStatusPriority(paymentStatus) >= paymentStatusPriority(existing.payment_status)) {
      rowsById.set(id, row);
    }
  }

  return Array.from(rowsById.values());
}

// Fetch exchange rate
async function fetchExchangeRate(): Promise<number> {
  try {
    const response = await fetch("https://api.exchangerate-api.com/v4/latest/USD");
    const data = await response.json();
    return data.rates?.INR || 85;
  } catch {
    return 85; // Default fallback
  }
}

function parseHourBucketStart(raw: unknown): number | null {
  const text = String(raw || "").trim();
  const match = text.match(/^(\d{1,2}):\d{2}:\d{2}/);
  if (!match) return null;
  const hour = Number(match[1]);
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : null;
}

function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number } | null {
  const match = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function toUtcFromAccountLocalHour(dateStart: string, hour: number, timezoneOffsetHoursUtc: number): Date | null {
  const parsed = parseIsoDateParts(dateStart);
  if (!parsed) return null;
  const utcMillis =
    Date.UTC(parsed.year, parsed.month - 1, parsed.day, hour, 0, 0, 0) -
    timezoneOffsetHoursUtc * 60 * 60 * 1000;
  return new Date(utcMillis);
}

function isWithinRequestedRange(dayKey: string, startDate: string, endDate: string): boolean {
  return dayKey >= startDate && dayKey <= endDate;
}

function minIsoDate(left: string, right: string): string {
  return left <= right ? left : right;
}

function addConvertedMetaSpend(
  spendMap: Map<string, DailyMetaSpend>,
  dayKey: string,
  spend: number,
  currency: string,
  exchangeRate: number
) {
  const current = spendMap.get(dayKey) || { usd: 0, inr: 0 };
  if (currency === "INR") {
    current.inr += spend;
    current.usd += exchangeRate > 0 ? spend / exchangeRate : 0;
  } else {
    // Default to USD semantics for unknown currencies.
    current.usd += spend;
    current.inr += spend * exchangeRate;
  }
  spendMap.set(dayKey, current);
}

function isAccountLocalDayAlignedToReportingDay(timezoneOffsetHoursUtc: number, dayMode: ProfitSheetDayMode): boolean {
  const matchingOffset = dayMode === CALENDAR_DAY_MODE ? 5.5 : -6;
  return Math.abs(timezoneOffsetHoursUtc - matchingOffset) < 0.01;
}

function getReportingDayWindowMillis(dayKey: string, dayMode: ProfitSheetDayMode): { startMillis: number; endMillis: number } | null {
  const startTime = dayMode === CALENDAR_DAY_MODE ? "00:00" : "11:30";
  const startMillis = new Date(`${dayKey}T${startTime}:00+05:30`).getTime();
  if (!Number.isFinite(startMillis)) return null;
  return {
    startMillis,
    endMillis: startMillis + 24 * 60 * 60 * 1000,
  };
}

function isFullBusinessDayCovered(
  dayKey: string,
  accountWindow?: { startMillis: number; endMillis: number } | null,
  dayMode: ProfitSheetDayMode = BUSINESS_DAY_MODE
): boolean {
  if (!accountWindow) return true;
  const dayWindow = getReportingDayWindowMillis(dayKey, dayMode);
  if (!dayWindow) return false;
  return accountWindow.startMillis <= dayWindow.startMillis && accountWindow.endMillis >= dayWindow.endMillis;
}

function addHourlySpendToBusinessWindow(
  spendMap: Map<string, DailyMetaSpend>,
  row: {
    date_start?: string;
    spend?: string;
    hourly_stats_aggregated_by_advertiser_time_zone?: string;
  },
  timezoneOffsetHoursUtc: number,
  currency: string,
  exchangeRate: number,
  startDate: string,
  endDate: string,
  accountWindow?: { startMillis: number; endMillis: number } | null,
  nowMillis?: number,
  dayMode: ProfitSheetDayMode = BUSINESS_DAY_MODE
) {
  const spend = parseFloat(String(row.spend || "0"));
  if (!Number.isFinite(spend) || spend <= 0) return;

  const hour = parseHourBucketStart(row.hourly_stats_aggregated_by_advertiser_time_zone);
  if (hour === null) return;
  const dateStart = String(row.date_start || "");
  const bucketStart = toUtcFromAccountLocalHour(dateStart, hour, timezoneOffsetHoursUtc);
  if (!bucketStart || Number.isNaN(bucketStart.getTime())) return;

  const rawBucketStartMillis = bucketStart.getTime();
  if (Number.isFinite(nowMillis) && rawBucketStartMillis >= (nowMillis as number)) return;
  const rawBucketEndMillis = rawBucketStartMillis + 60 * 60 * 1000;
  const observedRawBucketEndMillis =
    Number.isFinite(nowMillis) && (nowMillis as number) > rawBucketStartMillis
      ? Math.min(rawBucketEndMillis, nowMillis as number)
      : rawBucketEndMillis;
  if (observedRawBucketEndMillis <= rawBucketStartMillis) return;

  const bucketStartMillis = Math.max(rawBucketStartMillis, accountWindow?.startMillis ?? rawBucketStartMillis);
  const bucketEndMillis = Math.min(
    observedRawBucketEndMillis,
    accountWindow?.endMillis ?? observedRawBucketEndMillis
  );
  if (bucketStartMillis >= bucketEndMillis) return;

  const observedBucketDurationMillis = observedRawBucketEndMillis - rawBucketStartMillis;
  const adjustedSpend = spend * ((bucketEndMillis - bucketStartMillis) / observedBucketDurationMillis);
  const clippedBucketStart = new Date(bucketStartMillis);
  const clippedBucketEnd = new Date(bucketEndMillis);
  const startDay = getCostaRicaBusinessDayKeyFromDate(clippedBucketStart, dayMode);
  const endDay = getCostaRicaBusinessDayKeyFromDate(new Date(clippedBucketEnd.getTime() - 1), dayMode);

  if (startDay === endDay) {
    if (isWithinRequestedRange(startDay, startDate, endDate)) {
      addConvertedMetaSpend(spendMap, startDay, adjustedSpend, currency, exchangeRate);
    }
    return;
  }

  const splitTime = dayMode === CALENDAR_DAY_MODE ? "00:00" : "11:30";
  const splitBoundary = new Date(`${endDay}T${splitTime}:00+05:30`);
  const splitMillis = splitBoundary.getTime();
  const startMillis = clippedBucketStart.getTime();
  const endMillis = clippedBucketEnd.getTime();
  const leftMillis = Math.max(0, Math.min(endMillis, splitMillis) - startMillis);
  const rightMillis = Math.max(0, endMillis - Math.max(startMillis, splitMillis));
  const totalMillis = leftMillis + rightMillis;
  if (totalMillis <= 0) return;

  const leftSpend = adjustedSpend * (leftMillis / totalMillis);
  const rightSpend = adjustedSpend - leftSpend;

  if (leftSpend > 0 && isWithinRequestedRange(startDay, startDate, endDate)) {
    addConvertedMetaSpend(spendMap, startDay, leftSpend, currency, exchangeRate);
  }
  if (rightSpend > 0 && isWithinRequestedRange(endDay, startDate, endDate)) {
    addConvertedMetaSpend(spendMap, endDay, rightSpend, currency, exchangeRate);
  }
}

// Fetch Meta Ads daily spend for a date range, normalized to 11:30 AM IST business-day windows.
export async function fetchMetaAdsDailySpend(
  supabase: SupabaseClient,
  startDate: string,
  endDate: string,
  exchangeRate: number,
  nowMillis = Date.now(),
  accountBreakdown?: AccountSpendBreakdown[],
  dayMode: ProfitSheetDayMode = BUSINESS_DAY_MODE
): Promise<Map<string, DailyMetaSpend>> {
  const accountRange = dayMode === CALENDAR_DAY_MODE
    ? {
        startMillis: new Date(`${startDate}T00:00:00+05:30`).getTime(),
        endMillis: new Date(`${addDaysToIsoDate(endDate, 1)}T00:00:00+05:30`).getTime(),
      }
    : { startDate, endDate };
  let credentials;
  if (accountBreakdown) {
    const { data, error } = await supabase.from("settings").select("value").eq("key", "meta_ad_accounts").maybeSingle();
    if (error) throw new Error("Unable to load ad accounts. Please try again.");
    const config = normalizeMetaAdAccountsSettings(data?.value);
    const missingToken = config.accounts.find((account) =>
      getMetaAccountWindowForRequest(account, startDate, endDate, dayMode) && !account.accessToken
    );
    if (missingToken) throw new Error(`Meta access is missing for ${missingToken.label || missingToken.accountId}. Update it in Ad Accounts.`);
    credentials = getMetaAccountCredentialsFromSettings(config, accountRange);
  } else {
    credentials = await getMetaAccountCredentialsForRange(supabase, accountRange);
  }

  credentials = await scopeNormalMetaCredentials(supabase, credentials);

  if (credentials.length === 0) {
    return new Map();
  }

  try {
    const spendMap = new Map<string, DailyMetaSpend>();

    for (const credential of credentials) {
      const { accountId: adAccountId, accessToken } = credential;
      const campaignFilter = `&filtering=${encodeURIComponent(normalCampaignFilter(credential))}`;
      const accountWindow = getMetaAccountWindowForRequest(credential, startDate, endDate, dayMode);
      if (!accountWindow) continue;
      const accountSpendMap = new Map<string, DailyMetaSpend>();
      const accountUrl = `${META_BASE_URL}/act_${adAccountId}?fields=id,name,currency,timezone_name,timezone_offset_hours_utc&access_token=${accessToken}`;
      const accountResponse = await fetch(accountUrl, { cache: "no-store", signal: AbortSignal.timeout(20000) });
      const accountData = await accountResponse.json().catch(() => null);
      if (!accountResponse.ok || accountData?.error) {
        if (accountBreakdown || dayMode === CALENDAR_DAY_MODE) {
          const deniedReadAccess = Number(accountData?.error?.code) === 200 &&
            /ads_management|ads_read/i.test(String(accountData?.error?.message || ""));
          if (deniedReadAccess) {
            throw new Error(`Meta denied ads_read access to ${credential.label || adAccountId}. Restore that account's read permission to sync its reporting dates.`);
          }
          throw new Error(`Unable to fetch spend for ${credential.label || adAccountId}. Check the account's Meta access and try again.`);
        }
        console.error(`Meta account fetch failed for act_${adAccountId}:`, accountData?.error || accountResponse.status);
        continue;
      }

      const currency = String(accountData?.currency || "USD").toUpperCase();
      if ((accountBreakdown || dayMode === CALENDAR_DAY_MODE) && currency !== "USD" && currency !== "INR") {
        throw new Error(`Currency conversion for ${currency} is unavailable for ${credential.label || adAccountId}.`);
      }
      const timezoneOffsetHoursUtcRaw = Number(accountData?.timezone_offset_hours_utc);
      const timezoneOffsetHoursUtc = Number.isFinite(timezoneOffsetHoursUtcRaw) ? timezoneOffsetHoursUtcRaw : -6;

      // Meta expects inclusive advertiser-local dates. Request only dates that
      // overlap this reporting window, including any split hour at its edges.
      const localDate = (ms: number) => new Date(ms + timezoneOffsetHoursUtc * 3600000).toISOString().slice(0, 10);
      const queryStartDate = localDate(accountWindow.startMillis);
      const queryEndDate = localDate(Math.min(accountWindow.endMillis, nowMillis) - 1);
      if (queryStartDate > queryEndDate) continue;
      const dateParams = `time_range={"since":"${queryStartDate}","until":"${queryEndDate}"}`;
      const hourlyUrl =
        `${META_BASE_URL}/act_${adAccountId}/insights` +
        `?fields=date_start,date_stop,spend` +
        `&time_increment=1&breakdowns=hourly_stats_aggregated_by_advertiser_time_zone` +
        `&${dateParams}${campaignFilter}&limit=5000&access_token=${accessToken}`;
      const dailyFallbackUrl =
        `${META_BASE_URL}/act_${adAccountId}/insights` +
        `?fields=date_start,spend&time_increment=1&${dateParams}${campaignFilter}&limit=500&access_token=${accessToken}`;

      const [hourlyResponse, dailyResponse] = await Promise.all([
        fetch(hourlyUrl, { cache: "no-store", signal: AbortSignal.timeout(20000) }),
        fetch(dailyFallbackUrl, { cache: "no-store", signal: AbortSignal.timeout(20000) }),
      ]);
      const hourlyData = await hourlyResponse.json().catch(() => null);
      const dailyData = await dailyResponse.json().catch(() => null);

      // A breakdown must be complete; do not display failed or truncated accounts as zero.
      if ((accountBreakdown || dayMode === CALENDAR_DAY_MODE) && (
        !hourlyResponse.ok || hourlyData?.error || !Array.isArray(hourlyData?.data) ||
        !dailyResponse.ok || dailyData?.error || !Array.isArray(dailyData?.data) ||
        hourlyData?.paging?.next || dailyData?.paging?.next
      )) {
        throw new Error(`Complete spend data is unavailable for ${credential.label || adAccountId}. Please try again.`);
      }

      const hourlyRows: Array<{
        date_start?: string;
        spend?: string;
        hourly_stats_aggregated_by_advertiser_time_zone?: string;
      }> = Array.isArray(hourlyData?.data) ? hourlyData.data : [];
      const dailyRows: Array<{ date_start?: string; spend?: string }> = Array.isArray(dailyData?.data)
        ? dailyData.data
        : [];
      const dailyAppliedDays = new Set<string>();

      if (isAccountLocalDayAlignedToReportingDay(timezoneOffsetHoursUtc, dayMode)) {
        dailyRows.forEach((day) => {
          const spend = parseFloat(String(day.spend || "0"));
          if (!Number.isFinite(spend) || spend <= 0) return;
          const dayKey = String(day.date_start || "");
          if (!isWithinRequestedRange(dayKey, startDate, endDate)) return;
          if (dayKey < accountWindow.startDate || dayKey > accountWindow.endDate) return;
          if (!isFullBusinessDayCovered(dayKey, accountWindow, dayMode)) return;
          addConvertedMetaSpend(accountSpendMap, dayKey, spend, currency, exchangeRate);
          dailyAppliedDays.add(dayKey);
        });
      }

      for (const day of dailyRows) {
        const key=String(day.date_start||"");
        if (!dailyAppliedDays.has(key) && Number(day.spend)>0 && key>=queryStartDate && key<=queryEndDate &&
            !hourlyRows.some(hour=>hour.date_start===key)) {
          throw new Error(`Hourly spend is incomplete for ${credential.label || adAccountId} on ${key}. Saved figures have been kept.`);
        }
      }

      if (hourlyRows.length > 0) {
        hourlyRows.forEach((row) => {
          if (dailyAppliedDays.has(String(row.date_start || ""))) return;
          addHourlySpendToBusinessWindow(
            accountSpendMap,
            row,
            timezoneOffsetHoursUtc,
            currency,
            exchangeRate,
            startDate,
            endDate,
            accountWindow,
            nowMillis,
            dayMode
          );
        });
      } else {
        // Fallback in case hourly breakdown is unavailable for an account.
        dailyRows.forEach((day) => {
          const spend = parseFloat(String(day.spend || "0"));
          if (!Number.isFinite(spend) || spend <= 0) return;
          const dayKey = String(day.date_start || "");
          if (dailyAppliedDays.has(dayKey)) return;
          if (!isWithinRequestedRange(dayKey, startDate, endDate)) return;
          if (dayKey < accountWindow.startDate || dayKey > accountWindow.endDate) return;
          if (accountBreakdown || dayMode === CALENDAR_DAY_MODE) throw new Error(`Hourly spend is unavailable for ${credential.label || adAccountId}. Its reporting window cannot be calculated accurately yet.`);
          addConvertedMetaSpend(accountSpendMap, dayKey, spend, currency, exchangeRate);
        });
      }

      let accountUSD = 0;
      let accountINR = 0;
      for (const [day, spend] of accountSpendMap) {
        const total = spendMap.get(day) || { usd: 0, inr: 0 };
        total.usd += spend.usd;
        total.inr += spend.inr;
        if (currency === "INR") {
          total.indianSpendInr = (total.indianSpendInr || 0) + spend.inr;
          total.indianAccounts = [
            ...(total.indianAccounts || []),
            { accountId: adAccountId, accountName: credential.label || String(accountData.name || adAccountId), spendInr: spend.inr },
          ];
        }
        spendMap.set(day, total);
        accountUSD += spend.usd;
        accountINR += spend.inr;
      }
      accountBreakdown?.push({
        accountId: adAccountId,
        accountName: credential.label || String(accountData.name || adAccountId),
        currency,
        spend: currency === "INR" ? accountINR : accountUSD,
        usd: accountUSD,
        inr: accountINR,
      });

      if (!Array.isArray(dailyData?.data)) {
        console.error(`Meta fallback fetch returned no data for act_${adAccountId}`, dailyData?.error || dailyData);
      }
    }

    return spendMap;
  } catch (error) {
    if (accountBreakdown || dayMode === CALENDAR_DAY_MODE) throw error;
    console.error("Meta Ads fetch error:", error);
    return new Map();
  }
}

// Get day of week
function getDayOfWeek(dateStr: string): string {
  const date = new Date(dateStr);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return days[date.getDay()];
}

function getIstDateTimeParts(date: Date): { dayKey: string; hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const dayKey = `${get("year")}-${get("month")}-${get("day")}`;
  const hour = Number(get("hour"));
  const minute = Number(get("minute"));
  return { dayKey, hour: Number.isFinite(hour) ? hour : 0, minute: Number.isFinite(minute) ? minute : 0 };
}

function getCostaRicaBusinessDayKeyFromDate(date: Date, dayMode: ProfitSheetDayMode = BUSINESS_DAY_MODE): string {
  const { dayKey, hour, minute } = getIstDateTimeParts(date);
  if (dayMode === CALENDAR_DAY_MODE) return dayKey;
  const isBeforeBoundary = hour < 11 || (hour === 11 && minute < 30);
  return isBeforeBoundary ? addDaysToIsoDate(dayKey, -1) : dayKey;
}

function addDaysToIsoDate(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split("T")[0];
}

function getProfitSheetGstRate(date: string): number {
  return date >= GST_RATE_CHANGE_DATE ? CURRENT_GST_RATE : LEGACY_GST_RATE;
}

function calculateTotals(profitSheet: ProfitSheetRow[]) {
  const totals = profitSheet.reduce(
      (acc, row) => ({
        revenue: acc.revenue + row.revenue,
        grossRevenue: acc.grossRevenue + (row.grossRevenue || 0),
        refundAmount: acc.refundAmount + (row.refundAmount || 0),
        gst: acc.gst + row.gst,
        adsCostUSD: acc.adsCostUSD + row.adsCostUSD,
        adsCostINR: acc.adsCostINR + row.adsCostINR,
        netRevenue: acc.netRevenue + row.netRevenue,
        bundleRevenue: acc.bundleRevenue + row.bundleRevenue,
        transactionCount: acc.transactionCount + row.transactionCount,
        bundlePurchases: acc.bundlePurchases + row.bundlePurchases,
        salesCount: acc.salesCount + (row.salesCount || row.transactionCount || 0),
        refundCount: acc.refundCount + (row.refundCount || 0),
      }),
      {
        revenue: 0,
        grossRevenue: 0,
        refundAmount: 0,
        gst: 0,
        adsCostUSD: 0,
        adsCostINR: 0,
        netRevenue: 0,
        bundleRevenue: 0,
        transactionCount: 0,
        bundlePurchases: 0,
        salesCount: 0,
        refundCount: 0,
      }
    );

  const overallRoas = totals.adsCostINR > 0 ? totals.bundleRevenue / totals.adsCostINR : 0;
  const overallProfitPercent = totals.revenue > 0 ? (totals.netRevenue / totals.revenue) * 100 : 0;

  return {
    ...totals,
    roas: overallRoas,
    profitPercent: overallProfitPercent,
  };
}

type FinancialRow = {
  createdAt: Date;
  dayKey: string;
  kind: "sale" | "refund";
  amount: number;
  signedAmount: number;
  salesGstPaise: number;
  type: string;
  gateway: "payu" | "paytm" | "pinelabs" | "airpay" | "shiprocket" | "superprofile";
};

export async function loadProfitFinancialRows(supabase: SupabaseClient, startDate: string, endDate: string, dayMode: ProfitSheetDayMode) {
  const payuFetchEnd = dayMode === CALENDAR_DAY_MODE ? endDate : addDaysToIsoDate(endDate, 1);
  const payuTransactions = (await getPayUTransactions(startDate, payuFetchEnd)).filter((txn) => !isSoulmateTransaction(txn));
  const savedPurchases = await loadSavedPurchases(supabase, payuTransactions);
  const paymentRows = buildSyncedPaymentRows(payuTransactions, savedPurchases);
  const financialRows: FinancialRow[] = payuTransactions
    .map((txn) => {
      const financial = classifyPayUEvent(txn as unknown as Record<string, unknown>);
      if (financial.kind === "ignore") return null;
      const createdAt = new Date(String(txn.addedon || "").replace(" ", "T") + "+05:30");
      if (Number.isNaN(createdAt.getTime())) return null;
      const dayKey = getCostaRicaBusinessDayKeyFromDate(createdAt, dayMode);
      if (dayKey < startDate || dayKey > endDate) return null;
      return {
        createdAt,
        dayKey,
        gateway: "payu",
        kind: financial.kind,
        amount: financial.amount,
        signedAmount: financial.signedAmount,
        salesGstPaise: orderSalesGstPaise(savedPurchases.get(parentPaymentId(txn) || "") || {}, Math.round(financial.amount * 100), dayKey),
        type: purchaseMetadata(txn, savedPurchases.get(parentPaymentId(txn) || "")).type,
      } as FinancialRow;
    })
    .filter((row): row is FinancialRow => !!row);

  // Backup gateway sales are verified into the same ledger by callback/status/reconciliation.
  // Never query PayU for these orders or synthesize PayU identifiers.
  for (let offset = 0; ; offset += 1000) {
    const backupRows = await supabase.from("payments").select("id,amount,type,paid_at,created_at,gateway,gst_amount,gst_rate,tax_mode")
      .in("gateway", ["paytm", "pinelabs", "airpay", "shiprocket"]).eq("payment_mode", "live").in("payment_status", ["paid", "refunded"])
      .gte("paid_at", `${addDaysToIsoDate(startDate, -1)}T00:00:00Z`).lt("paid_at", `${addDaysToIsoDate(endDate, 2)}T00:00:00Z`)
      .order("id").range(offset, offset + 999);
    if (backupRows.error) throw new Error("Unable to read backup gateway sales");
    for (const payment of backupRows.data) {
      const createdAt = new Date(payment.paid_at || payment.created_at);
      const dayKey = getCostaRicaBusinessDayKeyFromDate(createdAt, dayMode);
      if (dayKey < startDate || dayKey > endDate) continue;
      financialRows.push({ gateway: payment.gateway as FinancialRow["gateway"], createdAt, dayKey, kind: payment.amount < 0 ? "refund" : "sale", amount: Math.abs(payment.amount) / 100, signedAmount: payment.amount / 100, salesGstPaise: orderSalesGstPaise(payment, Math.abs(payment.amount), dayKey), type: payment.type });
    }
    if (backupRows.data.length < 1000) break;
  }

  const observedSales = await readSuperProfileFinance(supabase,
    `${addDaysToIsoDate(startDate, -1)}T00:00:00Z`, `${addDaysToIsoDate(endDate, 2)}T00:00:00Z`);
  for (const payment of observedSales) {
    const createdAt = new Date(payment.occurredAt);
    const dayKey = getCostaRicaBusinessDayKeyFromDate(createdAt, dayMode);
    if (dayKey < startDate || dayKey > endDate) continue;
    financialRows.push({gateway:"superprofile", createdAt, dayKey, kind:"sale",
      amount:payment.amount / 100, signedAmount:payment.amount / 100, salesGstPaise:orderSalesGstPaise(payment, payment.amount, dayKey), type:payment.type});
  }
  return { financialRows, paymentRows };
}

async function buildProfitSheetRows(
  supabase: SupabaseClient,
  startDate: string,
  endDate: string,
  exchangeRate: number,
  dayMode: ProfitSheetDayMode = BUSINESS_DAY_MODE
): Promise<{ rows: ProfitSheetRow[]; source: string; paymentRows: SyncedPaymentRow[] }> {
  console.log(`Using exchange rate: ${exchangeRate}`);

  // A financial sync must fail rather than silently save incomplete Meta spend.
  const metaSpendMap = await fetchMetaAdsDailySpend(supabase, startDate, endDate, exchangeRate, Date.now(), [], dayMode);
  console.log(`Fetched Meta Ads spend for ${metaSpendMap.size} days`);

  const dates: string[] = [];
  const current = new Date(startDate);
  const end = new Date(endDate);
  while (current <= end) {
    dates.push(current.toISOString().split("T")[0]);
    current.setDate(current.getDate() + 1);
  }

  const { financialRows, paymentRows } = await loadProfitFinancialRows(supabase, startDate, endDate, dayMode);
  const sourceUsed = financialRows.some(row => row.gateway === "superprofile")
    ? "payu_live_and_verified_backups_superprofile_observed" : "payu_live_and_verified_backups";
  console.log(`Profit sheet financial source: ${sourceUsed}, rows: ${financialRows.length}`);

  const rows: ProfitSheetRow[] = dates.map((costaRicaDate) => {
    const dayTransactions = financialRows.filter((txn) => txn.dayKey === costaRicaDate);
    const grossRevenue = dayTransactions
      .filter((event) => event.kind === "sale")
      .reduce((sum, event) => sum + event.amount, 0);
    const refundAmount = dayTransactions
      .filter((event) => event.kind === "refund")
      .reduce((sum, event) => sum + event.amount, 0);
    const revenue = grossRevenue - refundAmount;
    const dailyMetaSpend = metaSpendMap.get(costaRicaDate) || { usd: 0, inr: 0 };
    const indianAdSpendInr = indianAdGstApplies(costaRicaDate) ? dailyMetaSpend.indianSpendInr || 0 : 0;
    const salesGstPaise = indianAdGstApplies(costaRicaDate)
      ? dayTransactions.reduce((sum, event) => sum + (event.kind === "refund" ? -1 : 1) * event.salesGstPaise, 0)
      : undefined;
    const { revenueGst, adGstCredit, gst: currentGst } = calculateProfitSheetGst(revenue, getProfitSheetGstRate(costaRicaDate), directIndianSpend(dailyMetaSpend.indianAccounts || []), salesGstPaise);
    const gst = indianAdGstApplies(costaRicaDate) ? currentGst : revenue * LEGACY_GST_RATE;
    const gstBreakdown = indianAdGstApplies(costaRicaDate)
      ? { revenueGst, adGstCredit, indianAdSpendInr, indianAdAccounts: dailyMetaSpend.indianAccounts || [] }
      : undefined;
    const adsCostUSD = dailyMetaSpend.usd;
    const adsCostINR = dailyMetaSpend.inr;
    const netRevenue = revenue - gst - adsCostINR;
    const profitPercent = revenue > 0 ? (netRevenue / revenue) * 100 : 0;
    const salesCount = dayTransactions.filter((event) => event.kind === "sale").length;
    const refundCount = dayTransactions.filter((event) => event.kind === "refund").length;
    const bundleSaleEvents = dayTransactions.filter(
      (event) => event.kind === "sale" && isBundlePurchaseType(event.type)
    );
    const bundleRefundAmount = dayTransactions
      .filter((event) => event.kind === "refund" && isBundlePurchaseType(event.type))
      .reduce((sum, event) => sum + event.amount, 0);
    const bundleRevenue = bundleSaleEvents.reduce((sum, event) => sum + event.amount, 0) - bundleRefundAmount;
    const bundlePurchases = bundleSaleEvents.length;
    const bundleRoas = adsCostINR > 0 ? bundleRevenue / adsCostINR : 0;

    return {
      date: costaRicaDate,
      day: getDayOfWeek(costaRicaDate),
      revenue,
      grossRevenue,
      refundAmount,
      gst,
      salesGstPaise,
      gstBreakdown,
      adsCostUSD,
      adsCostINR,
      netRevenue,
      profitPercent,
      roas: bundleRoas,
      bundleRevenue,
      transactionCount: salesCount,
      bundlePurchases,
      salesCount,
      refundCount,
    };
  });

  return { rows, source: sourceUsed, paymentRows };
}

function toDbRow(row: ProfitSheetRow, exchangeRate: number, source: string, observedAt: string) {
  const nowIso = new Date().toISOString();
  return {
    date: String(row.date),
    day: String(row.day),
    revenue: row.revenue,
    gross_revenue: row.grossRevenue || 0,
    refund_amount: row.refundAmount || 0,
    gst: row.gst,
    sales_gst_paise: row.salesGstPaise ?? null,
    indian_ad_spend_inr: row.gstBreakdown?.indianAdSpendInr ?? null,
    indian_ad_accounts: row.gstBreakdown?.indianAdAccounts ?? null,
    ads_cost_usd: row.adsCostUSD,
    ads_cost_inr: row.adsCostINR,
    net_revenue: row.netRevenue,
    profit_percent: row.profitPercent,
    roas: row.roas,
    bundle_revenue: row.bundleRevenue,
    transaction_count: row.transactionCount,
    bundle_purchases: row.bundlePurchases,
    sales_count: row.salesCount || row.transactionCount || 0,
    refund_count: row.refundCount || 0,
    exchange_rate: exchangeRate,
    source,
    synced_at: observedAt,
    updated_at: nowIso,
  };
}

function fromDbRow(row: Record<string, unknown>, dayMode: ProfitSheetDayMode): ProfitSheetRow {
  const revenue = Number(row.revenue || 0);
  const adsCostINR = Number(row.ads_cost_inr || 0);
  // Older rows have no saved per-account spend yet. Preserve their prior gross
  // GST until they are synced, rather than inventing an input credit of zero.
  const hasIndianAdSpend = indianAdGstApplies(String(row.date || "")) &&
    row.indian_ad_spend_inr !== null && row.indian_ad_spend_inr !== undefined;
  const indianAdSpendInr = hasIndianAdSpend ? Number(row.indian_ad_spend_inr) : 0;
  const indianAdAccounts = Array.isArray(row.indian_ad_accounts) ? row.indian_ad_accounts as IndianAdAccountSpend[] : [];
  const salesGstPaise = row.sales_gst_paise == null ? undefined : Number(row.sales_gst_paise);
  const calculation = calculateProfitSheetGst(revenue, getProfitSheetGstRate(String(row.date || "")), directIndianSpend(indianAdAccounts), salesGstPaise);
  const gst = indianAdGstApplies(String(row.date || ""))
    ? hasIndianAdSpend ? calculation.gst : calculation.revenueGst
    : revenue * LEGACY_GST_RATE;
  const gstBreakdown = hasIndianAdSpend ? {
    revenueGst: calculation.revenueGst,
    adGstCredit: calculation.adGstCredit,
    indianAdSpendInr,
    indianAdAccounts,
  } : undefined;
  const netRevenue = revenue - gst - adsCostINR;
  const profitPercent = revenue > 0 ? (netRevenue / revenue) * 100 : 0;

  const balanceAccounts = Array.isArray(row.account_balance_breakdown)
    ? row.account_balance_breakdown
    : [];
  const accountBalance = row.account_balance_captured_at
    ? {
        date: String(row.date),
        dayMode,
        accounts: balanceAccounts,
        totalUSD: Number(row.account_balance_usd || 0),
        totalINR: Number(row.account_balance_inr || 0),
        exchangeRate: Number(row.account_balance_exchange_rate || 0),
        fetchedAt: String(row.account_balance_captured_at),
      }
    : undefined;

  return {
    date: String(row.date),
    day: String(row.day),
    revenue,
    salesGstPaise,
    grossRevenue: Number(row.gross_revenue || 0),
    refundAmount: Number(row.refund_amount || 0),
    gst,
    gstBreakdown,
    adsCostUSD: Number(row.ads_cost_usd || 0),
    adsCostINR,
    netRevenue,
    profitPercent,
    roas: Number(row.roas || 0),
    bundleRevenue: Number(row.bundle_revenue || 0),
    transactionCount: Number(row.transaction_count || 0),
    bundlePurchases: Number(row.bundle_purchases || 0),
    salesCount: Number(row.sales_count || 0),
    refundCount: Number(row.refund_count || 0),
    accountBalance,
    reportingTimeNote: String(row.source || "").includes("superprofile_observed") ? SUPERPROFILE_REPORTING_NOTE : undefined,
    spendUnavailable: incompleteProfitSnapshot({date:String(row.date),synced_at:row.synced_at as string,source:row.source as string},dayMode),
  };
}

function profitSheetTableForMode(dayMode: ProfitSheetDayMode): string {
  return dayMode === CALENDAR_DAY_MODE ? "profit_sheet_calendar" : "profit_sheet";
}

async function readProfitSheetRows(supabase: SupabaseClient, startDate: string, endDate: string, dayMode: ProfitSheetDayMode = BUSINESS_DAY_MODE): Promise<ProfitSheetRow[]> {
  const { data, error } = await supabase
    .from(profitSheetTableForMode(dayMode))
    .select("*")
    .gte("date", startDate)
    .lte("date", endDate)
    .order("date", { ascending: true });

  if (error) {
    throw new Error(error.message || "Failed to read profit sheet");
  }

  return (data || []).map(row => fromDbRow(row, dayMode));
}

function getMissingReportingRanges(rows: ProfitSheetRow[], startDate: string, endDate: string): Array<{ startDate: string; endDate: string; days: number }> {
  const savedDates = new Set(rows.map((row) => row.date));
  const ranges: Array<{ startDate: string; endDate: string; days: number }> = [];
  for (let date = startDate; date <= endDate; date = addDaysToIsoDate(date, 1)) {
    if (savedDates.has(date)) continue;
    const current = ranges[ranges.length - 1];
    if (current && addDaysToIsoDate(current.endDate, 1) === date) {
      current.endDate = date;
      current.days++;
    } else {
      ranges.push({ startDate: date, endDate: date, days: 1 });
    }
  }
  return ranges;
}

export async function syncProfitSheetRows(
  supabase: SupabaseClient,
  startDate: string,
  endDate: string,
  exchangeRate: number,
  dayMode: ProfitSheetDayMode = BUSINESS_DAY_MODE
): Promise<{ rows: ProfitSheetRow[]; source: string }> {
  const observedAt = new Date().toISOString();
  const result = await buildProfitSheetRows(supabase, startDate, endDate, exchangeRate, dayMode);
  if (result.rows.length > 0) {
    const { error } = await supabase
      .from(profitSheetTableForMode(dayMode))
      .upsert(result.rows.map((row) => toDbRow(row, exchangeRate, result.source, observedAt)), { onConflict: "date" });

    if (error) {
      throw new Error(error.message || "Failed to sync profit sheet");
    }
  }
  return result;
}

// Dashboard requests can display any saved range. Historical gap recovery runs
// separately, so neither a long selection nor a legacy sync=range can backfill it.
function dashboardRefreshDates(params: URLSearchParams, start: string, end: string, today: string) {
  const legacyRange = params.get("sync") === "range";
  const from = legacyRange ? params.get("syncStartDate") || start : start;
  const to = legacyRange ? params.get("syncEndDate") || end : end;
  const picked = params.get("refreshDates")?.split(",");
  return [addDaysToIsoDate(today, -1), today].filter(date =>
    date >= start && date <= end && date >= from && date <= to && (!picked || picked.includes(date))
  );
}

async function handleGET(request: NextRequest, refreshWarning: string | null = null) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const supabase = createClient(url, serviceKey, {
      global: {fetch: (input, init) => fetch(input, {...init, cache: "no-store"})},
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { searchParams } = new URL(request.url);
    const token = request.headers.get("x-admin-session") || searchParams.get("token");
    const dayModeParam = searchParams.get("dayMode");
    if (dayModeParam && dayModeParam !== BUSINESS_DAY_MODE && dayModeParam !== CALENDAR_DAY_MODE) {
      return NextResponse.json({ error: "Choose a valid profit-sheet day mode." }, { status: 400 });
    }
    const dayMode: ProfitSheetDayMode = dayModeParam === CALENDAR_DAY_MODE ? CALENDAR_DAY_MODE : BUSINESS_DAY_MODE;
    const businessToday = getCostaRicaBusinessDayKeyFromDate(new Date(), dayMode);
    const requestedEndDate = searchParams.get("endDate") || businessToday;
    const endDate = minIsoDate(requestedEndDate, businessToday);
    const requestedStartDate = searchParams.get("startDate") || APP_LAUNCH_DATE;
    const startDate = requestedStartDate > endDate ? endDate : requestedStartDate;

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: sessionData } = await supabase
      .from("admin_sessions")
      .select("*")
      .eq("id", token)
      .single();

    if (!sessionData) {
      return NextResponse.json({ error: "Invalid session" }, { status: 401 });
    }

    if (new Date(sessionData.expires_at) < new Date()) {
      return NextResponse.json({ error: "Session expired" }, { status: 401 });
    }

    const adSource = parseAdSource(searchParams);
    const sourceBreakdownDate = searchParams.get("revenueBreakdownDate");
    if (adSource !== "all" && sourceBreakdownDate !== null) {
      if (sourceBreakdownDate < APP_LAUNCH_DATE || sourceBreakdownDate > businessToday) return NextResponse.json({ error: "Choose a valid reporting date." }, { status: 400 });
      const [day] = await readAdSourceFinance(supabase, "astrorekha", adSource, sourceBreakdownDate, sourceBreakdownDate, dayMode);
      const names: Record<string, string> = { superprofile: "Cosmofeed (verification time)", airpay: "Airpay", payu: "PayU", paytm: "Paytm", pinelabs: "Pine Labs", shiprocket: "Shiprocket Fastrr", coupon: "Coupon" };
      const gateways = Object.entries(day.gateways).map(([gateway, totals]) => ({ gateway, name: names[gateway] || gateway,
        received: totals.received / 100, refunds: totals.refunds / 100, revenue: (totals.received - totals.refunds) / 100,
        salesCount: totals.salesCount, refundCount: totals.refundCount }));
      return NextResponse.json({ date: sourceBreakdownDate, dayMode, adSource, gateways, received: day.received / 100,
        refunds: day.refund / 100, revenue: (day.received - day.refund) / 100, fetchedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
    }
    let syncedRange: { start: string; end: string } | null = null;
    let syncWarning: string | null = refreshWarning;
    const sync = searchParams.get("sync");
    const manual = sync === "range" || sync === "last2" || (!sync && searchParams.get("refresh") === "1");
    const reportRate = async () => {
      if (dashboardRefreshDates(searchParams, requestedStartDate, endDate, businessToday).length) return fetchExchangeRate();
      const saved = await supabase.from(profitSheetTableForMode(dayMode)).select("exchange_rate")
        .lte("date", endDate).gt("exchange_rate", 0).order("date", {ascending:false}).limit(1).maybeSingle();
      const rate = Number(saved.data?.exchange_rate);
      if (saved.error || !Number.isFinite(rate) || rate <= 0) throw new Error("Saved exchange rate unavailable.");
      return rate;
    };
    let refreshedRate: number | undefined;
    if (manual && adSource !== "google" && !searchParams.has("breakdownDate") && sourceBreakdownDate === null) {
      const dates = dashboardRefreshDates(searchParams, requestedStartDate, endDate, businessToday);
      if (dates.length) {
        const from = dates[0], to = dates[dates.length - 1];
        try {
          refreshedRate = Number(searchParams.get("exchangeRate")) || await fetchExchangeRate();
          await syncProfitSheetRows(supabase, from, to, refreshedRate, dayMode);
          syncedRange = { start: from, end: to };
        } catch (error) {
          syncWarning = `${error instanceof Error ? error.message : "Refresh unavailable."} Showing saved ad spend; missing spend remains unavailable.`;
        }
      }
    }
    if (adSource !== "all" && !searchParams.has("breakdownDate")) {
      const [saved, finance] = await Promise.all([readProfitSheetRows(supabase, startDate, endDate, dayMode), readAdSourceFinance(supabase, "astrorekha", adSource, startDate, endDate, dayMode)]);
      const googleRate = refreshedRate || Number(searchParams.get("exchangeRate")) || await reportRate();
      const google = adSource === "google" ? await readGoogleSpend("astrorekha", startDate, endDate, dayMode, googleRate, supabase, searchParams.get("refreshDates")?.split(",")) : null;
      const rows = finance.map((day) => {
        const baseline = saved.find((row) => row.date === day.date);
        const revenue = (day.received - day.refund) / 100;
        const cost = google ? googleSpendForDay(google, day.date) : null;
        const spendKnown = adSource === "meta" ? !!baseline && !baseline.spendUnavailable : cost !== null;
        const adsCostINR = adSource === "google" ? cost?.total ?? null : spendKnown ? baseline!.adsCostINR : null;
        const indianAdSpendInr = adSource === "google" ? cost?.indian ?? 0 : spendKnown ? baseline!.gstBreakdown?.indianAdSpendInr || 0 : 0;
        const calc = calculateProfitSheetGst(revenue, getProfitSheetGstRate(day.date), adSource === "google" ? indianAdSpendInr : directIndianSpend(baseline?.gstBreakdown?.indianAdAccounts || []), day.salesTax);
        const gst = indianAdGstApplies(day.date) ? calc.gst : revenue * LEGACY_GST_RATE;
        const profit = adsCostINR === null ? null : revenue - gst - adsCostINR;
        return { date: day.date, day: getDayOfWeek(day.date), revenue, grossRevenue: day.received / 100, refundAmount: day.refund / 100,
          gst: spendKnown ? gst : null, gstBreakdown: { ...calc, indianAdSpendInr, indianAdAccounts: adSource === "meta" && spendKnown ? baseline!.gstBreakdown?.indianAdAccounts || [] : cost && google ? google.accounts.filter(a => a.account.currency === "INR").map(a => ({accountId:a.account.id,accountName:a.account.name,spendInr:a.dailySpendInr[day.date]?.indian || 0})) : [] },
          adsCostUSD: adSource === "google" ? adsCostINR === null ? null : adsCostINR / googleRate : spendKnown ? baseline!.adsCostUSD : null, adsCostINR, netRevenue: profit,
          profitPercent: profit === null ? null : revenue > 0 ? profit / revenue * 100 : 0,
          roas: adsCostINR ? (day.bundleReceived - day.bundleRefund) / 100 / adsCostINR : null,
          bundleRevenue: (day.bundleReceived - day.bundleRefund) / 100, transactionCount: day.orders, salesCount: day.orders, refundCount: day.refunds, bundlePurchases: day.bundleOrders,
          accountBalance: adSource === "meta" && spendKnown ? baseline!.accountBalance : undefined, spendUnavailable: !spendKnown,
          financialBounds: google && !spendKnown ? profitFinancialBounds(googleSpendBoundsForDay(google, day.date), revenue, getProfitSheetGstRate(day.date), day.date, googleRate, 0, 0, 0, day.salesTax) : undefined };
      });
      return NextResponse.json({ rows, adSource, dayMode, exchangeRate: googleRate, fetchedAt: new Date().toISOString(),
        source: "source_filtered_payments", dateRange: { start: startDate, end: endDate }, missingRanges: [], syncedRange,
        syncWarning: [adSource === "google" ? google?.warnings.join(" ") : [syncWarning, saved.some(row=>row.spendUnavailable) ? "Some reporting days have not finished syncing. Their spend and profit remain unavailable until refreshed." : null].filter(Boolean).join(" "), finance.some(day=>day.superProfileObservedOrders) ? SUPERPROFILE_REPORTING_NOTE : null].filter(Boolean).join(" ") || null }, { headers: { "Cache-Control": "no-store" } });
    }

    const revenueDate = searchParams.get("revenueBreakdownDate");
    if (revenueDate !== null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(revenueDate) ||
        !Number.isFinite(Date.parse(`${revenueDate}T00:00:00Z`)) ||
        new Date(`${revenueDate}T00:00:00Z`).toISOString().slice(0, 10) !== revenueDate ||
        revenueDate < APP_LAUNCH_DATE || revenueDate > businessToday) {
        return NextResponse.json({ error: "Choose a valid reporting date." }, { status: 400 });
      }
      // Use exactly the same events and day boundaries as the Profit Sheet sync.
      // Opening the breakdown never refreshes or writes the saved sheet.
      const { financialRows } = await loadProfitFinancialRows(supabase, revenueDate, revenueDate, dayMode);
      const gatewayNames = { superprofile: "Cosmofeed (verification time)", airpay: "Airpay", payu: "PayU", paytm: "Paytm", pinelabs: "Pine Labs", shiprocket: "Shiprocket Fastrr" } as const;
      const gateways = (Object.keys(gatewayNames) as FinancialRow["gateway"][])
        .filter(gateway => !["shiprocket", "superprofile"].includes(gateway) || financialRows.some(event => event.gateway === gateway)).map((gateway) => {
        const events = financialRows.filter((event) => event.gateway === gateway);
        const sales = events.filter((event) => event.kind === "sale");
        const refunds = events.filter((event) => event.kind === "refund");
        const receivedPaise = sales.reduce((sum, event) => sum + Math.round(event.amount * 100), 0);
        const refundPaise = refunds.reduce((sum, event) => sum + Math.round(event.amount * 100), 0);
        return { gateway, name: gatewayNames[gateway], received: receivedPaise / 100,
          refunds: refundPaise / 100, revenue: (receivedPaise - refundPaise) / 100,
          salesCount: sales.length, refundCount: refunds.length };
      });
      const sum = (key: "received" | "refunds" | "revenue") => gateways.reduce((total, row) => total + Math.round(row[key] * 100), 0) / 100;
      return NextResponse.json({ date: revenueDate, dayMode, gateways,
        received: sum("received"), refunds: sum("refunds"), revenue: sum("revenue"), fetchedAt: new Date().toISOString() },
        { headers: { "Cache-Control": "no-store" } });
    }

    if (searchParams.get("sync") === "gst") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
        !indianAdGstApplies(startDate) || endDate > addDaysToIsoDate(startDate, 6)) {
        return NextResponse.json({ error: "Choose a valid range of up to seven days." }, { status: 400 });
      }
      const table = profitSheetTableForMode(dayMode);
      const { data: savedRows, error: savedRowsError } = await supabase.from(table)
        .select("date,revenue,ads_cost_inr,sales_gst_paise")
        .gte("date", startDate).lte("date", endDate)
        .is("indian_ad_spend_inr", null);
      if (savedRowsError) throw new Error("Unable to read saved Profit Sheet rows.");
      if (!savedRows?.length) return NextResponse.json({ updatedDates: [] });

      const spendMap = await fetchMetaAdsDailySpend(supabase, startDate, endDate, 1, Date.now(), [], dayMode);
      const updatedDates: string[] = [];
      for (const savedRow of savedRows) {
        const spend = spendMap.get(savedRow.date);
        const indianAdSpendInr = spend?.indianSpendInr || 0;
        const { gst } = calculateProfitSheetGst(Number(savedRow.revenue || 0), getProfitSheetGstRate(savedRow.date), directIndianSpend(spend?.indianAccounts || []), savedRow.sales_gst_paise);
        const netRevenue = Number(savedRow.revenue || 0) - gst - Number(savedRow.ads_cost_inr || 0);
        const profitPercent = Number(savedRow.revenue || 0) > 0 ? (netRevenue / Number(savedRow.revenue)) * 100 : 0;
        const { error: updateError } = await supabase.from(table).update({
          gst,
          indian_ad_spend_inr: indianAdSpendInr,
          indian_ad_accounts: spend?.indianAccounts || [],
          net_revenue: netRevenue,
          profit_percent: profitPercent,
          updated_at: new Date().toISOString(),
        }).eq("date", savedRow.date).is("indian_ad_spend_inr", null);
        if (updateError) throw new Error(`Unable to update GST for ${savedRow.date}: ${updateError.message}`);
        updatedDates.push(savedRow.date);
      }
      return NextResponse.json({ updatedDates }, { headers: { "Cache-Control": "no-store" } });
    }

    const breakdownDate = searchParams.get("breakdownDate");
    if (breakdownDate !== null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(breakdownDate) ||
        !Number.isFinite(Date.parse(`${breakdownDate}T00:00:00Z`)) ||
        new Date(`${breakdownDate}T00:00:00Z`).toISOString().slice(0, 10) !== breakdownDate ||
        breakdownDate < APP_LAUNCH_DATE || breakdownDate > businessToday) {
        return NextResponse.json({ error: "Choose a valid reporting date." }, { status: 400 });
      }
      // Reuse the day's saved exchange rate so the breakdown can be compared with its row.
      const { data: savedDay, error: savedDayError } = await supabase
        .from(profitSheetTableForMode(dayMode)).select("exchange_rate").eq("date", breakdownDate).maybeSingle();
      if (savedDayError) throw new Error("Unable to read the reporting day's exchange rate.");
      const savedRate = Number(savedDay?.exchange_rate);
      const exchangeRate = Number.isFinite(savedRate) && savedRate > 0 ? savedRate : await fetchExchangeRate();
      const accounts: AccountSpendBreakdown[] = [];
      const spend = adSource === "google" ? new Map() : await fetchMetaAdsDailySpend(supabase, breakdownDate, breakdownDate, exchangeRate, Date.now(), accounts, dayMode);
      const total = spend.get(breakdownDate) || { usd: 0, inr: 0 };
      if (adSource !== "meta") {
        const google = await readGoogleSpend("astrorekha", breakdownDate, breakdownDate, dayMode, exchangeRate, supabase);
        if (!google.complete) return NextResponse.json({ error: google.warnings.join(" ") || "Google spend unavailable for this window." }, { status: 503 });
        for (const account of google.accounts) {
          const cost = account.dailySpendInr[breakdownDate]?.total || 0;
          if (!account.campaigns.length && !cost) continue;
          const usd = cost / exchangeRate;
          accounts.push({ accountId: account.account.id, accountName: account.account.name, currency: account.account.currency,
            spend: account.account.currency === "USD" ? usd : cost, usd, inr: cost });
          total.inr += cost; total.usd += usd;
        }
      }
      return NextResponse.json({
        date: breakdownDate,
        accounts: accounts.sort((a, b) => b.inr - a.inr),
        totalUSD: total.usd,
        totalINR: total.inr,
        exchangeRate,
        dayMode,
        fetchedAt: new Date().toISOString(),
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const customExchangeRate = searchParams.get("exchangeRate");
    const exchangeRate = refreshedRate ?? (customExchangeRate ? parseFloat(customExchangeRate) : await reportRate());
    const rows = await readProfitSheetRows(supabase, startDate, endDate, dayMode);
    const missingRanges = getMissingReportingRanges(rows, startDate, endDate);
    // A missing Meta day must not hide verified receipts or erase saved dates.
    // Read-only fallback: never persist unknown spend as zero, and never borrow another timing's totals.
    const missingRows = missingRanges.length ? (await readAdSourceFinance(supabase, "astrorekha", "all", startDate, endDate, dayMode))
      .filter(day => !rows.some(row => row.date === day.date)).map(day => ({
        date: day.date, day: getDayOfWeek(day.date), revenue: (day.received - day.refund) / 100,
        grossRevenue: day.received / 100, refundAmount: day.refund / 100,
        gst: null, adsCostUSD: null, adsCostINR: null, netRevenue: null, profitPercent: null, roas: null,
        bundleRevenue: (day.bundleReceived - day.bundleRefund) / 100, transactionCount: day.orders,
        salesCount: day.orders, refundCount: day.refunds, bundlePurchases: day.bundleOrders, spendUnavailable: true,
        reportingTimeNote: day.superProfileObservedOrders ? SUPERPROFILE_REPORTING_NOTE : undefined,
      })) : [];
    if (missingRanges.length) syncWarning = [syncWarning,
      `Ad spend is unavailable for ${missingRanges.map(range => range.startDate === range.endDate ? range.startDate : `${range.startDate}–${range.endDate}`).join(", ")}. Revenue for those dates uses saved payment records; profit and ROAS remain unavailable.`
    ].filter(Boolean).join(" ");
    const google = await readGoogleSpend("astrorekha", startDate, endDate, dayMode, exchangeRate, supabase, searchParams.get("refreshDates")?.split(","));
    const combinedRows = rows.map(row => {
      const cost = googleSpendForDay(google, row.date);
      if (!cost || row.spendUnavailable) return { ...row, adsCostINR: null, adsCostUSD: null, gst: null, netRevenue: null, profitPercent: null, roas: null, spendUnavailable: true,
        financialBounds: row.spendUnavailable ? undefined : profitFinancialBounds(googleSpendBoundsForDay(google, row.date), row.revenue, getProfitSheetGstRate(row.date), row.date, exchangeRate, row.adsCostINR, directIndianSpend(row.gstBreakdown?.indianAdAccounts || []), row.adsCostUSD, row.salesGstPaise) };
      const adsCostINR = row.adsCostINR + cost.total;
      const indianAdSpendInr = (row.gstBreakdown?.indianAdSpendInr || 0) + cost.indian;
      const calc = calculateProfitSheetGst(row.revenue, getProfitSheetGstRate(row.date), directIndianSpend(row.gstBreakdown?.indianAdAccounts || []) + cost.indian, row.salesGstPaise);
      const gst = indianAdGstApplies(row.date) ? calc.gst : row.gst;
      const netRevenue = row.revenue - gst - adsCostINR;
      return { ...row, adsCostINR, adsCostUSD: row.adsCostUSD + cost.total / exchangeRate, gst,
        gstBreakdown: { ...row.gstBreakdown, ...calc, indianAdSpendInr, indianAdAccounts: [...(row.gstBreakdown?.indianAdAccounts || []), ...google.accounts.filter(a => a.account.currency === "INR").map(a => ({accountId:a.account.id,accountName:a.account.name,spendInr:a.dailySpendInr[row.date]?.indian || 0}))] }, netRevenue,
        profitPercent: row.revenue > 0 ? netRevenue / row.revenue * 100 : 0,
        roas: adsCostINR > 0 ? row.bundleRevenue / adsCostINR : null };
    });
    const displayRows = [...combinedRows, ...missingRows].sort((a, b) => a.date.localeCompare(b.date));
    return NextResponse.json({
      rows: displayRows,
      totals: google.complete && !missingRows.length && !rows.some(row=>row.spendUnavailable) ? calculateTotals(combinedRows as ProfitSheetRow[]) : {
        ...calculateTotals(displayRows as ProfitSheetRow[]), adsCostINR: null, adsCostUSD: null, gst: null, netRevenue: null, profitPercent: null, roas: null,
      },
      exchangeRate,
      dayMode,
      source: dayMode === CALENDAR_DAY_MODE ? "supabase_profit_sheet_calendar" : "supabase_profit_sheet",
      dateRange: { start: startDate, end: endDate },
      missingRanges,
      syncedRange,
      syncWarning: [syncWarning, ...google.warnings, displayRows.some(row=>row.reportingTimeNote) ? SUPERPROFILE_REPORTING_NOTE : null].filter(Boolean).join(" ") || null,
    });
  } catch (error) {
    console.error("Profit sheet error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to generate profit sheet" },
      { status: 500 }
    );
  }
}

// Authentication and workspace authorization run before any cached data can be read.
async function handleCachedGET(request: NextRequest) {
  if (parseAdSource(new URL(request.url).searchParams) === "google") return googleProfitResponse(request, "astrorekha");
  const params = new URL(request.url).searchParams;
  const mode = params.get("dayMode") || BUSINESS_DAY_MODE;
  if (mode !== BUSINESS_DAY_MODE && mode !== CALENDAR_DAY_MODE) return NextResponse.json({error: "Choose a valid reporting day."}, {status: 400});
  const today = getCostaRicaBusinessDayKeyFromDate(new Date(), mode);
  const end = params.get("endDate") || today;
  const start = params.get("startDate") || APP_LAUNCH_DATE;
  const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  if (!validDate(start) || !validDate(end) || start > end || start > today || start < APP_LAUNCH_DATE || Date.parse(end) - Date.parse(start) >= 366 * 86400000) {
    return NextResponse.json({error: "Choose a valid date range of up to 366 days."}, {status: 400});
  }
  const rate = params.get("exchangeRate");
  if (rate && (!Number.isFinite(Number(rate)) || Number(rate) <= 0)) return NextResponse.json({error: "Choose a valid exchange rate."}, {status: 400});
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {auth: {persistSession: false, autoRefreshToken: false}});
  if (params.has("breakdownDate") || params.has("revenueBreakdownDate")) return handleGET(request);
  if (params.get("sync") === "range") {
    const from = params.get("syncStartDate") || start;
    const to = params.get("syncEndDate") || end;
    if (!validDate(from) || !validDate(to) || from > to || from < APP_LAUNCH_DATE) {
      return NextResponse.json({error: "Choose a valid refresh range."}, {status: 400});
    }
  }
  if (params.has("sync")) {
    // A historical request from an older tab must not evict other reports.
    if (params.get("sync") !== "gst" && !dashboardRefreshDates(params, start, end, today).length) {
      return handleGET(request);
    }
    // Invalidate first so concurrent refreshes cannot publish an older snapshot afterward.
    await invalidateProfitReports(db);
    const response = await handleGET(request);
    await invalidateProfitReports(db);
    return response;
  }
  const normalized = new URL(request.url);
  normalized.searchParams.set("startDate", start);
  normalized.searchParams.set("endDate", minIsoDate(end, today));
  normalized.searchParams.set("dayMode", mode);
  const manual = params.get("refresh") === "1";
  const load = async () => {
    let refreshWarning: string | null = null;
    const recent = dashboardRefreshDates(params, start, end, today);
    if (!manual && recent.length) {
      const first = recent[0], last = recent[recent.length - 1];
      const {data, error} = await db.from(profitSheetTableForMode(mode)).select("date,synced_at,source")
        .gte("date", first).lte("date", last);
      if (error) throw new Error("Unable to read the saved reporting window.");
      const due = dueProfitDates(data || [], first, last, mode);
      if (due.length) {
        try {
          const exchangeRate = rate ? Number(rate) : await fetchExchangeRate();
          await syncProfitSheetRows(db, due[0], due[due.length - 1], exchangeRate, mode);
        } catch (error) {
          refreshWarning = `${error instanceof Error ? error.message : "Meta refresh unavailable."} Showing saved figures; missing spend remains unavailable.`;
        }
      }
    }
    return handleGET(new NextRequest(normalized, {headers: request.headers}), refreshWarning);
  };
  return cachedProfitReport(db, profitReportCacheKey(normalized.searchParams), load, after, undefined, manual);
}
export const GET=withAdminAccess(async request => withPlatformFees(request, await withTopUpCharges(request, await handleCachedGET(request), "astrorekha"), "astrorekha"));
