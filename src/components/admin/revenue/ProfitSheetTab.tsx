"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, ArrowUp, ArrowDown, Info, X, ChevronLeft, ChevronRight, RefreshCw, Loader2 } from "lucide-react";
import {DraggableProfitTable,ProfitColumnRow,ProfitColumnHeader,ProfitColumnGroup} from "@/components/admin/DraggableProfitTable";
import {normalIndiaRow} from "@/lib/india-profit-views";
import IndiaNormalProfitTable from "./IndiaNormalProfitTable";
import PlatformFeeDetail from "@/components/admin/PlatformFeeDetail";
import TopUpBreakdownButton from "@/components/admin/TopUpBreakdownButton";
import RevenueBreakdownButton from "@/components/admin/RevenueBreakdownButton";
import SpendBreakdownButton from "@/components/admin/SpendBreakdownButton";
import AccountBalanceButton from "@/components/admin/AccountBalanceButton";
import GstBreakdownButton from "@/components/admin/GstBreakdownButton";
import GoogleProfitSavedNote from "@/components/admin/GoogleProfitSavedNote";
import GoogleProfitReportingDay from "@/components/admin/GoogleProfitReportingDay";
import {useAdSource} from "@/components/admin/AcquisitionView";
import {googleProfitToday} from "@/lib/google-profit-region";
import type {TopUpBreakdownEntry} from "@/lib/profit-fees";
import type {AccountBalanceSummary,ProfitSheetGstBreakdown} from "@/lib/profit-sheet-types";
import {sumProfitFinancialBounds,type ProfitFinancialBounds} from "@/lib/profit-financial-bounds";
import {GOOGLE_SPLIT_HOUR_NOTICE} from "@/lib/google-ads-reporting-notices";
import {INDIAN_AD_GST_START_DATE} from "@/lib/profit-sheet-gst";
export type ProfitSheetDayMode = "business_1130_ist" | "calendar_ist";
const META_IST_TIMEZONE = "Asia/Kolkata";
const META_BUSINESS_BOUNDARY_HOUR = 11;
const META_BUSINESS_BOUNDARY_MINUTE = 30;
type CalendarRange = { startDate: string; endDate: string };
type CalendarCell = { isoDate: string; day: number; inCurrentMonth: boolean };

export interface ProfitSheetRow {
  platformFee?: number | null;
  platformFeeGst?: number | null;
  estimatedFeePayments?: number;
  reportingTimeNote?: string;
  knownPlatformFee?: number;
  fastrrCommission?: number;
  platformFeeNote?: string;
  topUpCharge?: number | null;
  topUpGstCredit?: number | null;
  topUps?: TopUpBreakdownEntry[];
  topUpNote?: string;
  retainedAt?: string;
  financialBounds?: ProfitFinancialBounds;
  spendUnavailable?: boolean;
  profitUnavailable?: boolean;
  date: string;           // Costa Rica date (e.g., "2026-03-13")
  day: string;            // Day of week (e.g., "Sat")
  revenue: number;        // Net revenue after refunds for that Costa Rica day
  grossRevenue?: number;  // Gross received amount before refunds
  refundAmount?: number;  // Refund amount for that day
  gst: number;            // Revenue GST less direct ad GST and estimated Shiprocket top-up GST
  gstBreakdown?: ProfitSheetGstBreakdown;
  adsCostUSD: number;     // Meta Ads spend in USD
  adsCostINR: number;     // Meta Ads spend converted to INR
  netRevenue: number;     // Revenue - GST - Ads Cost (INR)
  profitPercent?: number; // Net Revenue / Revenue * 100
  roas: number;           // Bundle purchase revenue / Ads Cost INR (if ads cost > 0)
  bundleRevenue?: number; // Revenue from bundle purchases only
  transactionCount: number;
  bundlePurchases: number;
  accountBalance?: AccountBalanceSummary;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function getIstDateTimeParts(date: Date): {
  dayKey: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: META_IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const hour = Number(get("hour"));
  const minute = Number(get("minute"));
  return {
    dayKey: `${year}-${pad2(month)}-${pad2(day)}`,
    year: Number.isFinite(year) ? year : 1970,
    month: Number.isFinite(month) ? month : 1,
    day: Number.isFinite(day) ? day : 1,
    hour: Number.isFinite(hour) ? hour : 0,
    minute: Number.isFinite(minute) ? minute : 0,
  };
}

function shiftIsoDate(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split("T")[0];
}

function getCurrentBusinessDateIso(now: Date = new Date()): string {
  const ist = getIstDateTimeParts(now);
  const isBeforeBoundary =
    ist.hour < META_BUSINESS_BOUNDARY_HOUR ||
    (ist.hour === META_BUSINESS_BOUNDARY_HOUR && ist.minute < META_BUSINESS_BOUNDARY_MINUTE);
  return isBeforeBoundary ? shiftIsoDate(ist.dayKey, -1) : ist.dayKey;
}

function getFirstDayOfMonthIso(isoDate: string): string {
  const [year, month] = isoDate.split("-").map((v) => Number(v));
  return `${year}-${pad2(month)}-01`;
}

function getMonthStartUtcDate(isoDate: string): Date {
  const [year, month] = isoDate.split("-").map((v) => Number(v));
  return new Date(Date.UTC(year, month - 1, 1));
}

function shiftMonthStartUtcDate(monthStart: Date, months: number): Date {
  return new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + months, 1));
}

function buildMonthGrid(viewMonthStart: Date): CalendarCell[] {
  const firstDayIso = viewMonthStart.toISOString().split("T")[0];
  const weekdayIndex = (viewMonthStart.getUTCDay() + 6) % 7;
  const gridStartIso = shiftIsoDate(firstDayIso, -weekdayIndex);
  const currentMonth = viewMonthStart.getUTCMonth();
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const isoDate = shiftIsoDate(gridStartIso, i);
    const cellDate = new Date(`${isoDate}T00:00:00.000Z`);
    cells.push({
      isoDate,
      day: cellDate.getUTCDate(),
      inCurrentMonth: cellDate.getUTCMonth() === currentMonth,
    });
  }
  return cells;
}

function formatCalendarDateLabel(isoDate: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: META_IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(`${isoDate}T12:00:00.000Z`));
}

function formatCalendarDateShort(isoDate: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: META_IST_TIMEZONE,
    day: "2-digit",
    month: "short",
  }).format(new Date(`${isoDate}T12:00:00.000Z`));
}

type ProfitSheetSortKey =
  | "date"
  | "day"
  | "grossRevenue"
  | "refundAmount"
  | "revenue"
  | "gst"
  | "adsCostUSD"
  | "adsCostINR"
  | "platformFee"
  | "topUpCharge"
  | "netRevenue"
  | "profitPercent"
  | "roas"
  | "bundlePurchases"
  | "transactionCount";

type ProfitSheetSortDirection = "asc" | "desc" | null;

// Profit Sheet Tab Component
export default function ProfitSheetTab({
  accountLabel, hideControls=false, hideTable=false, scope="astrorekha", currency="INR", minimumDate="2026-03-13",
  dayMode,
  setDayMode,
  refreshing,
  syncProgress,
  fetchedAt,
  data,
  loading,
  error,
  startDate,
  endDate,
  setStartDate,
  setEndDate,
  periodFilter,
  setPeriodFilter,
  roasFilter,
  setRoasFilter,
  selectedDates,
  setSelectedDates,
  exchangeRate,
  setExchangeRate,
  onRefresh,
  onRefreshWithRate,
}: {
  accountLabel?: string; hideControls?: boolean; hideTable?: boolean; scope?: "astrorekha" | "astro-map"; currency?: "INR" | "USD"; minimumDate?: string;
  dayMode: ProfitSheetDayMode;
  setDayMode: (mode: ProfitSheetDayMode) => void;
  refreshing: boolean;
  syncProgress: string;
  fetchedAt: string | null;
  data: ProfitSheetRow[];
  loading: boolean;
  error: string | null;
  startDate: string;
  endDate: string;
  setStartDate: (v: string) => void;
  setEndDate: (v: string) => void;
  periodFilter: string;
  setPeriodFilter: (v: string) => void;
  roasFilter: string;
  setRoasFilter: (v: string) => void;
  selectedDates: string[];
  setSelectedDates: (dates: string[]) => void;
  exchangeRate: string;
  setExchangeRate: (v: string) => void;
  onRefresh: () => void;
  onRefreshWithRate: (rate: number) => void;
}) {
  const currentAdSource = useAdSource();
  const astroMap = scope === "astro-map";
  const adSource = astroMap ? "meta" : currentAdSource;
  const normalIndia = scope === "astrorekha" && (adSource === "meta" || adSource === "google") && currency === "INR";
  const costsUnavailable = data.some(row => row.spendUnavailable);
  const profitUnavailable = costsUnavailable || data.some(row=>row.profitUnavailable);
  const adjustedProfitUnavailable = profitUnavailable || data.some(row => row.topUpCharge === null || row.platformFee === null);
  const actionableError = error?.split(GOOGLE_SPLIT_HOUR_NOTICE).join("").trim();
  const formatCurrency = (value: number) => {
    if (value == null || !Number.isFinite(value)) return "—";
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
    }).format(value);
  };

  const formatUsd = (value: number) => new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const profitMinRangeStart = minimumDate;
  const [pickerStartDate, setPickerStartDate] = useState<string>(startDate);
  const [pickerEndDate, setPickerEndDate] = useState<string>(endDate);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const calendarDropdownRef = useRef<HTMLDivElement | null>(null);
  const [calendarMonthStart, setCalendarMonthStart] = useState<Date>(() => {
    const focusDate = endDate || startDate || (dayMode === "calendar_ist" ? getIstDateTimeParts(new Date()).dayKey : getCurrentBusinessDateIso());
    return getMonthStartUtcDate(focusDate);
  });
  const [isSpecificDaysOpen, setIsSpecificDaysOpen] = useState(false);
  const specificDaysDropdownRef = useRef<HTMLDivElement | null>(null);
  const [specificDaysMonthStart, setSpecificDaysMonthStart] = useState<Date>(() => {
    const focusDate = selectedDates[selectedDates.length - 1] || endDate || startDate || (dayMode === "calendar_ist" ? getIstDateTimeParts(new Date()).dayKey : getCurrentBusinessDateIso());
    return getMonthStartUtcDate(focusDate);
  });
  const [profitSortKey, setProfitSortKey] = useState<ProfitSheetSortKey | null>(null);
  const [profitSortDirection, setProfitSortDirection] = useState<ProfitSheetSortDirection>(null);
  const [gstRefreshProgress, setGstRefreshProgress] = useState<string | null>(null);
  const [gstRefreshError, setGstRefreshError] = useState<string | null>(null);

  useEffect(() => {
    setPickerStartDate(startDate);
    setPickerEndDate(endDate);
  }, [startDate, endDate]);

  useEffect(() => {
    if (!isCalendarOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (calendarDropdownRef.current && target && !calendarDropdownRef.current.contains(target)) {
        setIsCalendarOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsCalendarOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isCalendarOpen]);

  useEffect(() => {
    if (!isSpecificDaysOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (
        specificDaysDropdownRef.current &&
        target &&
        !specificDaysDropdownRef.current.contains(target)
      ) {
        setIsSpecificDaysOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsSpecificDaysOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isSpecificDaysOpen]);

  const maxSelectableBusinessDate = adSource === "google" ? googleProfitToday("astrorekha") : dayMode === "calendar_ist"
    ? getIstDateTimeParts(new Date()).dayKey
    : getCurrentBusinessDateIso();
  const maxMonthStart = getMonthStartUtcDate(maxSelectableBusinessDate);
  const secondCalendarMonthStart = useMemo(
    () => shiftMonthStartUtcDate(calendarMonthStart, 1),
    [calendarMonthStart]
  );
  const primaryCalendarCells = useMemo(() => buildMonthGrid(calendarMonthStart), [calendarMonthStart]);
  const secondaryCalendarCells = useMemo(
    () => buildMonthGrid(secondCalendarMonthStart),
    [secondCalendarMonthStart]
  );
  const selectedDateSet = useMemo(() => new Set(selectedDates), [selectedDates]);
  const specificSecondCalendarMonthStart = useMemo(
    () => shiftMonthStartUtcDate(specificDaysMonthStart, 1),
    [specificDaysMonthStart]
  );
  const specificPrimaryCalendarCells = useMemo(
    () => buildMonthGrid(specificDaysMonthStart),
    [specificDaysMonthStart]
  );
  const specificSecondaryCalendarCells = useMemo(
    () => buildMonthGrid(specificSecondCalendarMonthStart),
    [specificSecondCalendarMonthStart]
  );
  const primaryMonthLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: META_IST_TIMEZONE,
    month: "long",
    year: "numeric",
  }).format(calendarMonthStart);
  const secondaryMonthLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: META_IST_TIMEZONE,
    month: "long",
    year: "numeric",
  }).format(secondCalendarMonthStart);
  const specificPrimaryMonthLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: META_IST_TIMEZONE,
    month: "long",
    year: "numeric",
  }).format(specificDaysMonthStart);
  const specificSecondaryMonthLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: META_IST_TIMEZONE,
    month: "long",
    year: "numeric",
  }).format(specificSecondCalendarMonthStart);

  const clampToAllowedDate = (isoDate: string): string => {
    if (isoDate < profitMinRangeStart) return profitMinRangeStart;
    if (isoDate > maxSelectableBusinessDate) return maxSelectableBusinessDate;
    return isoDate;
  };

  const handleCalendarDateSelect = (isoDate: string) => {
    if (isoDate < profitMinRangeStart || isoDate > maxSelectableBusinessDate) {
      return;
    }
    if (!pickerStartDate || (pickerStartDate && pickerEndDate)) {
      setPickerStartDate(isoDate);
      setPickerEndDate("");
      return;
    }
    if (isoDate < pickerStartDate) {
      setPickerStartDate(isoDate);
      setPickerEndDate("");
      return;
    }
    setPickerEndDate(isoDate);
  };

  const applySpecificDateSelection = (dates: string[]) => {
    const normalizedDates = Array.from(
      new Set(
        dates
          .map((date) => clampToAllowedDate(date))
          .filter((date) => date >= profitMinRangeStart && date <= maxSelectableBusinessDate)
      )
    ).sort();

    setSelectedDates(normalizedDates);
    if (normalizedDates.length === 0) {
      return;
    }

    const firstDate = normalizedDates[0];
    const lastDate = normalizedDates[normalizedDates.length - 1];
    setStartDate(firstDate);
    setEndDate(lastDate);
    setPickerStartDate(firstDate);
    setPickerEndDate(lastDate);
    setCalendarMonthStart(getMonthStartUtcDate(lastDate));
  };

  const toggleSpecificDate = (isoDate: string) => {
    if (isoDate < profitMinRangeStart || isoDate > maxSelectableBusinessDate) {
      return;
    }

    const nextDates = selectedDateSet.has(isoDate)
      ? selectedDates.filter((date) => date !== isoDate)
      : [...selectedDates, isoDate];
    applySpecificDateSelection(nextDates);
  };

  const clearSpecificDates = () => {
    setSelectedDates([]);
  };

  const applyCustomRange = () => {
    if (!pickerStartDate) return;
    const normalizedStart = clampToAllowedDate(pickerStartDate);
    const normalizedEnd = clampToAllowedDate(pickerEndDate || pickerStartDate);
    const finalStartDate = normalizedStart <= normalizedEnd ? normalizedStart : normalizedEnd;
    const finalEndDate = normalizedStart <= normalizedEnd ? normalizedEnd : normalizedStart;
    setStartDate(finalStartDate);
    setEndDate(finalEndDate);
    setSelectedDates([]);
    setIsCalendarOpen(false);
  };

  const selectedRangeLabel = pickerStartDate
    ? `${formatCalendarDateLabel(pickerStartDate)}${
        pickerEndDate ? ` → ${formatCalendarDateLabel(pickerEndDate)}` : ""
      }`
    : "No date selected";

  const activeRangeStart = startDate || pickerStartDate;
  const activeRangeEnd = endDate || pickerEndDate || activeRangeStart;
  const activeRangeButtonLabel =
    activeRangeStart && activeRangeEnd
      ? activeRangeStart === activeRangeEnd
        ? formatCalendarDateShort(activeRangeStart)
        : `${formatCalendarDateShort(activeRangeStart)} - ${formatCalendarDateShort(activeRangeEnd)}`
      : "Select Range";

  const applyPeriodRange = (period: string) => {
    const [currentYear, currentMonth] = maxSelectableBusinessDate.split("-").map(Number);
    const monthMatch = period.match(/^month-(\d{2})$/);
    let startMonth = currentMonth;
    let monthCount = 1;

    if (monthMatch) {
      startMonth = Number(monthMatch[1]);
    } else if (/^q[1-4]$/.test(period)) {
      startMonth = (Number(period.slice(1)) - 1) * 3 + 1;
      monthCount = 3;
    }

    const periodYear = startMonth > currentMonth ? currentYear - 1 : currentYear;
    const rangeStart = `${periodYear}-${pad2(startMonth)}-01`;
    const rangeEndDate = new Date(Date.UTC(periodYear, startMonth - 1 + monthCount, 0));
    const naturalRangeEnd = rangeEndDate.toISOString().split("T")[0];
    const periodRange: CalendarRange = {
      startDate: period === "thisMonth" ? getFirstDayOfMonthIso(maxSelectableBusinessDate) : rangeStart,
      endDate: naturalRangeEnd > maxSelectableBusinessDate ? maxSelectableBusinessDate : naturalRangeEnd,
    };

    setPeriodFilter(period);
    periodRange.startDate = clampToAllowedDate(periodRange.startDate);
    periodRange.endDate = clampToAllowedDate(periodRange.endDate);
    setStartDate(periodRange.startDate);
    setEndDate(periodRange.endDate);
    setPickerStartDate(periodRange.startDate);
    setPickerEndDate(periodRange.endDate);
    setCalendarMonthStart(getMonthStartUtcDate(periodRange.endDate));
    setSelectedDates([]);
    setIsCalendarOpen(false);
  };

  const renderCalendarGrid = (cells: CalendarCell[]) => (
    <>
      <div className="grid grid-cols-7 gap-1 text-[11px] text-white/50 mb-2">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((weekday) => (
          <div key={weekday} className="text-center py-1">
            {weekday}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell) => {
          const isDisabled = cell.isoDate < profitMinRangeStart || cell.isoDate > maxSelectableBusinessDate;
          const isStart = pickerStartDate === cell.isoDate;
          const isEnd = pickerEndDate === cell.isoDate;
          const isInRange =
            !!pickerStartDate &&
            !!pickerEndDate &&
            cell.isoDate >= pickerStartDate &&
            cell.isoDate <= pickerEndDate;
          return (
            <button
              key={cell.isoDate}
              onClick={() => handleCalendarDateSelect(cell.isoDate)}
              disabled={isDisabled}
              className={`h-9 rounded-md text-sm transition-colors ${
                isStart || isEnd
                  ? "bg-primary text-white"
                  : isInRange
                  ? "bg-primary/25 text-white"
                  : cell.inCurrentMonth
                  ? "bg-white/5 text-white hover:bg-white/15"
                  : "bg-white/[0.02] text-white/45 hover:bg-white/10"
              } ${isDisabled ? "opacity-30 cursor-not-allowed" : ""}`}
              title={formatCalendarDateLabel(cell.isoDate)}
            >
              {cell.day}
            </button>
          );
        })}
      </div>
    </>
  );

  const renderSpecificDaysCalendarGrid = (cells: CalendarCell[]) => (
    <>
      <div className="grid grid-cols-7 gap-1 text-[11px] text-white/50 mb-2">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((weekday) => (
          <div key={weekday} className="text-center py-1">
            {weekday}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell) => {
          const isDisabled = cell.isoDate < profitMinRangeStart || cell.isoDate > maxSelectableBusinessDate;
          const isSelected = selectedDateSet.has(cell.isoDate);
          return (
            <button
              key={cell.isoDate}
              onClick={() => toggleSpecificDate(cell.isoDate)}
              disabled={isDisabled}
              className={`h-9 rounded-md text-sm transition-colors ${
                isSelected
                  ? "bg-primary text-white"
                  : cell.inCurrentMonth
                  ? "bg-white/5 text-white hover:bg-white/15"
                  : "bg-white/[0.02] text-white/45 hover:bg-white/10"
              } ${isDisabled ? "opacity-30 cursor-not-allowed" : ""}`}
              title={formatCalendarDateLabel(cell.isoDate)}
            >
              {cell.day}
            </button>
          );
        })}
      </div>
    </>
  );

  // Filter data based on filters
  const selectedRows = selectedDates.length > 0
    ? data.filter((row) => selectedDateSet.has(row.date))
    : [...data];
  // The India table applies its own ROAS filter using net revenue.
  let filteredData = normalIndia ? [] : selectedRows;
  const missingGstDates = astroMap ? [] : filteredData.filter((row) => row.date >= INDIAN_AD_GST_START_DATE && !row.gstBreakdown && !row.spendUnavailable).map((row) => row.date).sort();

  const refreshMissingGst = async () => {
    const token = localStorage.getItem("admin_session_token");
    if (!token) {
      setGstRefreshError("Your admin session has expired. Please sign in again.");
      return;
    }
    setGstRefreshError(null);
    try {
      let completed = 0;
      for (let index = 0; index < missingGstDates.length;) {
        const first = missingGstDates[index];
        const lastAllowed = new Date(`${first}T00:00:00Z`);
        lastAllowed.setUTCDate(lastAllowed.getUTCDate() + 6);
        let last = first;
        while (index < missingGstDates.length && missingGstDates[index] <= lastAllowed.toISOString().slice(0, 10)) {
          last = missingGstDates[index++];
        }
        setGstRefreshProgress(`Updating GST: ${completed} of ${missingGstDates.length} days`);
        const params = new URLSearchParams({ token, startDate: first, endDate: last, dayMode, sync: "gst" });
        const response = await fetch(`/api/admin/profit-sheet?${params}`, { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || `Unable to update GST for ${first}–${last}.`);
        completed += result.updatedDates?.length || 0;
      }
      setGstRefreshProgress(null);
      onRefresh();
    } catch (failure) {
      setGstRefreshProgress(null);
      setGstRefreshError(failure instanceof Error ? failure.message : "Unable to update GST.");
      onRefresh();
    }
  };

  // ROAS filter
  if (roasFilter === "positive") {
    filteredData = filteredData.filter(row => row.roas > 1);
  } else if (roasFilter === "negative") {
    filteredData = filteredData.filter(row => row.roas > 0 && row.roas <= 1);
  } else if (roasFilter === "noads") {
    filteredData = filteredData.filter(row => row.adsCostINR === 0);
  }

  const getSortValue = (row: ProfitSheetRow, key: ProfitSheetSortKey): string | number => {
    const weekdayOrder: Record<string, number> = {
      sun: 0,
      sunday: 0,
      mon: 1,
      monday: 1,
      tue: 2,
      tuesday: 2,
      wed: 3,
      wednesday: 3,
      thu: 4,
      thursday: 4,
      fri: 5,
      friday: 5,
      sat: 6,
      saturday: 6,
    };

    switch (key) {
      case "date":
        return new Date(`${row.date}T00:00:00`).getTime();
      case "day":
        return weekdayOrder[String(row.day || "").trim().toLowerCase()] ?? 99;
      case "grossRevenue":
        return row.grossRevenue ?? row.revenue;
      case "refundAmount":
        return row.refundAmount ?? 0;
      case "profitPercent":
        return row.profitPercent ?? 0;
      case "bundlePurchases":
        return row.bundlePurchases || 0;
      case "transactionCount":
        return row.transactionCount || 0;
      default:
        return Number(row[key] ?? 0);
    }
  };

  const sortProfitRows = (rows: ProfitSheetRow[]) => profitSortKey && profitSortDirection
    ? [...rows].sort((a, b) => {
        const aValue = getSortValue(a, profitSortKey);
        const bValue = getSortValue(b, profitSortKey);
        let comparison = 0;

        if (typeof aValue === "string" || typeof bValue === "string") {
          comparison = String(aValue).localeCompare(String(bValue));
        } else {
          comparison = aValue - bValue;
        }

        return profitSortDirection === "asc" ? comparison : -comparison;
      })
    : rows;

  const handleProfitSort = (key: ProfitSheetSortKey) => {
    if (profitSortKey !== key) {
      setProfitSortKey(key);
      setProfitSortDirection("asc");
      return;
    }

    if (profitSortDirection === "asc") {
      setProfitSortDirection("desc");
      return;
    }

    setProfitSortKey(null);
    setProfitSortDirection(null);
  };

  const SortableHeader = ({
    sortKey,
    children,
    align = "right",
  }: {
    sortKey: ProfitSheetSortKey;
    children: React.ReactNode;
    align?: "left" | "right";
  }) => {
    const isActive = profitSortKey === sortKey && !!profitSortDirection;
    const Icon = profitSortDirection === "asc" ? ArrowUp : ArrowDown;

    return (
      <ProfitColumnHeader aria-sort={isActive ? (profitSortDirection === "asc" ? "ascending" : "descending") : "none"} columnId={sortKey} className={`px-4 py-3 ${align === "right" ? "text-right" : "text-left"}`}>
        <button
          type="button"
          onClick={() => handleProfitSort(sortKey)}
          className={`inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
            align === "right" ? "justify-end" : "justify-start"
          } ${isActive ? "text-primary" : "text-white/70 hover:text-white"}`}
          title="Click to sort"
        >
          <span>{children}</span>
          {isActive ? <Icon className="w-3.5 h-3.5" /> : <ArrowUpDown className="w-3.5 h-3.5 opacity-45" />}
        </button>
      </ProfitColumnHeader>
    );
  };

  const calculateProfitTotals = (rows: ProfitSheetRow[]) => {
    const totals = rows.reduce(
      (acc, row) => ({
        revenue: acc.revenue + row.revenue,
        grossRevenue: acc.grossRevenue + (row.grossRevenue ?? row.revenue),
        refundAmount: acc.refundAmount + (row.refundAmount ?? 0),
        gst: acc.gst + row.gst,
        adsCostUSD: acc.adsCostUSD + row.adsCostUSD,
        adsCostINR: acc.adsCostINR + row.adsCostINR,
        netRevenue: acc.netRevenue + row.netRevenue,
        bundleRevenue: acc.bundleRevenue + (row.bundleRevenue ?? 0),
        transactionCount: acc.transactionCount + row.transactionCount,
        bundlePurchases: acc.bundlePurchases + row.bundlePurchases,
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
      }
    );

    return {
      ...totals,
      platformFee: rows.some(row => row.platformFee == null) ? null : rows.reduce((sum, row) => sum + row.platformFee!, 0),
      topUpCharge: rows.some(row => row.topUpCharge == null) ? null : rows.reduce((sum, row) => sum + row.topUpCharge!, 0),
      financialBounds: sumProfitFinancialBounds(rows),
      roas: totals.adsCostINR > 0 ? totals.bundleRevenue / totals.adsCostINR : 0,
      profitPercent: totals.revenue > 0 ? (totals.netRevenue / totals.revenue) * 100 : 0,
    };
  };

  const financialAmount = (value: number | null, bounds: ProfitFinancialBounds[keyof ProfitFinancialBounds] | undefined, usd = false) => {
    const format = usd ? formatUsd : formatCurrency;
    if (!bounds) return value == null || !Number.isFinite(value) ? "—" : format(value);
    if (Math.abs(bounds.max - bounds.min) < 0.000001) return format(bounds.min);
    return <span className="inline-flex flex-col text-white/80" title="Possible range from Google's whole-hour costs. No half-hour allocation is assumed.">
      <span>{format(Math.floor(bounds.min * 100) / 100)} – {format(Math.ceil(bounds.max * 100) / 100)}</span><span className="text-[10px] text-white/40">Range</span>
    </span>;
  };

  const gstChangeDate = INDIAN_AD_GST_START_DATE;
  const legacyRows = astroMap ? [] : sortProfitRows(filteredData.filter((row) => row.date < gstChangeDate));
  const currentRows = sortProfitRows(astroMap ? filteredData : filteredData.filter((row) => row.date >= gstChangeDate));
  const legacyTotals = calculateProfitTotals(legacyRows);
  const currentTotals = calculateProfitTotals(currentRows);
  const totals = calculateProfitTotals(filteredData);
  const hasLegacyDateSelection = !astroMap && (selectedDates.length > 0
    ? selectedDates.some((date) => date < gstChangeDate)
    : startDate < gstChangeDate);
  const hasCurrentDateSelection = astroMap || (selectedDates.length > 0
    ? selectedDates.some((date) => date >= gstChangeDate)
    : endDate >= gstChangeDate);
  const showCombinedTotals = !normalIndia && hasLegacyDateSelection && hasCurrentDateSelection;
  const profitColumnIds = ["date","day","grossRevenue","refundAmount","revenue","adsCostUSD","adsCostINR","gst","topUpCharge","platformFee","balance","netRevenue","profitPercent","roas","bundlePurchases","transactionCount"].filter(id => !astroMap || !["adsCostINR", "gst", "topUpCharge"].includes(id));
  const profitTableColumnWidths = [96, 72, 120, 105, 120, 105, 135, 135, 145, 145, 120, 90, 80, 125, 85];
  const getProfitTableColumnWidths = (showAccountBalance: boolean) => astroMap ? [96,72,120,105,120,105,145,...(showAccountBalance ? [150] : []),120,90,80,125,85] : showAccountBalance
    ? [...profitTableColumnWidths.slice(0, 10), 150, ...profitTableColumnWidths.slice(10)]
    : profitTableColumnWidths;
  const renderProfitTableColumns = (showAccountBalance: boolean) => (
    <ProfitColumnGroup>
      {getProfitTableColumnWidths(showAccountBalance).map((width, index) => (
        <col key={`${index}-${width}`} style={{ width }} />
      ))}
    </ProfitColumnGroup>
  );

  const renderProfitTable = ({
    title,
    subtitle,
    gstLabel,
    rows,
    tableTotals,
    overallTotals,
    showAccountBalance = false,
  }: {
    title: string;
    subtitle: string;
    gstLabel: string;
    rows: ProfitSheetRow[];
    tableTotals: ReturnType<typeof calculateProfitTotals>;
    overallTotals?: ReturnType<typeof calculateProfitTotals>;
    showAccountBalance?: boolean;
  }) => {
    const columnWidths = getProfitTableColumnWidths(showAccountBalance);
    const tableMinWidth = columnWidths.reduce((sum, width) => sum + width, 0);
    const renderBalanceCell = (accountBalance?: AccountBalanceSummary) => (
      <td className={`px-4 py-3 text-right text-sm ${accountBalance && accountBalance.totalUSD < 0 ? "text-red-300" : "text-green-300"}`}>
        {accountBalance ? (
          <div className="flex items-center justify-end gap-1 whitespace-nowrap">
            <span>{formatUsd(accountBalance.totalUSD)}</span>
            <AccountBalanceButton data={accountBalance} />
          </div>
        ) : <span className="text-white/30">—</span>}
      </td>
    );
    const renderBalanceTotalCell = () => (
      <td className="px-4 py-3 text-right text-sm text-white/30">—</td>
    );

    return (
      <section className="bg-[#1A2235] rounded-xl border border-white/10 overflow-hidden">
      <div className="border-b border-white/10 px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          <p className="mt-0.5 text-xs text-white/45">{subtitle}</p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <DraggableProfitTable preferenceKey={astroMap ? "astro-map:normal-profit" : `india:${adSource}`} allColumnIds={profitColumnIds} columnIds={profitColumnIds.filter(id=>showAccountBalance||id!=="balance")} className="w-full table-fixed" style={{ minWidth: tableMinWidth }}>
          {renderProfitTableColumns(showAccountBalance)}
          <thead>
            <ProfitColumnRow className="border-b border-white/10 bg-white/5">
              <SortableHeader sortKey="date" align="left">Date</SortableHeader>
              <SortableHeader sortKey="day" align="left">Day</SortableHeader>
              <SortableHeader sortKey="grossRevenue">Received</SortableHeader>
              <SortableHeader sortKey="refundAmount">Refund</SortableHeader>
              <SortableHeader sortKey="revenue">Revenue</SortableHeader>
              <SortableHeader sortKey="adsCostUSD">Ads (USD)</SortableHeader>
              {!astroMap && (<SortableHeader sortKey="adsCostINR">Ads (INR)</SortableHeader>)}
              {!astroMap && (<SortableHeader sortKey="gst">GST ({gstLabel})</SortableHeader>)}
              {!astroMap && (<SortableHeader sortKey="topUpCharge">Top-up charge</SortableHeader>)}
              <SortableHeader sortKey="platformFee">Platform fee</SortableHeader>
              {showAccountBalance && (
                <ProfitColumnHeader columnId="balance" className="px-4 py-3 text-right text-xs font-semibold text-white/70">Account Balance</ProfitColumnHeader>
              )}
              <SortableHeader sortKey="netRevenue">Profit</SortableHeader>
              <SortableHeader sortKey="profitPercent">Profit %</SortableHeader>
              <SortableHeader sortKey="roas">ROAS</SortableHeader>
              <SortableHeader sortKey="bundlePurchases">Bundle Purchases</SortableHeader>
              <SortableHeader sortKey="transactionCount">Orders</SortableHeader>
            </ProfitColumnRow>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <ProfitColumnRow>
                <td colSpan={profitColumnIds.length - (showAccountBalance ? 0 : 1)} className="py-8 text-center text-white/40">
                  No data in this table for the selected dates and filters
                </td>
              </ProfitColumnRow>
            ) : (
              rows.map((row, idx) => (
                  <ProfitColumnRow key={row.date} className={`border-b border-white/5 hover:bg-white/5 ${idx % 2 === 0 ? "bg-white/[0.02]" : ""}`}>
                    <td className="px-4 py-3 text-sm text-white/80">{formatDate(row.date)}<GoogleProfitSavedNote at={row.retainedAt} /></td>
                    <td className="px-4 py-3 text-sm text-white/60">{row.day}</td>
                    <td className="px-4 py-3 text-right text-sm font-medium text-green-400">{formatCurrency(row.grossRevenue ?? row.revenue)}</td>
                    <td className="px-4 py-3 text-right text-sm font-medium text-red-400">-{formatCurrency(row.refundAmount ?? 0)}</td>
                    <td className="px-4 py-3 text-right text-sm font-medium text-green-400">
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        {!astroMap && adSource !== "google" && <RevenueBreakdownButton date={row.date} savedRevenue={row.revenue} dayMode={dayMode} />}
                        {formatCurrency(row.revenue)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-red-400/50">{financialAmount(row.adsCostUSD, row.financialBounds?.adsCostUSD, true)}</td>
                    {!astroMap && (<td className="px-4 py-3 text-right text-sm text-red-400/70">
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        {financialAmount(row.adsCostINR, row.financialBounds?.adsCostINR)}
                        {!astroMap && adSource !== "google" && !row.spendUnavailable && <SpendBreakdownButton date={row.date} savedTotalINR={row.adsCostINR} dayMode={dayMode} />}
                      </div>
                    </td>)}
                    {!astroMap && (<td className="px-4 py-3 text-right text-sm text-amber-400/70">
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        {financialAmount(row.gst, row.financialBounds?.gst)}
                        {!row.spendUnavailable && !row.profitUnavailable && row.date >= gstChangeDate && <GstBreakdownButton date={row.date} revenue={row.revenue} breakdown={row.gstBreakdown} gst={row.gst} topUps={row.topUpNote ? undefined : row.topUps} rate={18} />}
                      </div>
                    </td>)}
                    {!astroMap && (<td className="px-4 py-3 text-right text-sm text-red-300"><div className="flex items-center justify-end gap-1">{financialAmount(row.topUpCharge ?? null, undefined)}<TopUpBreakdownButton date={row.date} entries={row.topUps || []} note={row.topUpNote} /></div></td>)}
                    <td className="px-4 py-3 text-right text-sm text-red-300"><div className="flex items-center justify-end gap-1">{financialAmount(row.platformFee ?? null, undefined)}{!astroMap && <PlatformFeeDetail date={row.date} knownMinor={Math.round((row.knownPlatformFee || 0)*100)} commissionMinor={row.fastrrCommission} note={row.platformFeeNote}/>}</div></td>
                    {showAccountBalance && renderBalanceCell(row.accountBalance)}
                    <td className={`px-4 py-3 text-right text-sm font-medium ${row.netRevenue >= 0 ? "text-green-400" : "text-red-400"}`}>{financialAmount(row.netRevenue, row.financialBounds?.netRevenue)}</td>
                    <td className={`px-4 py-3 text-right text-sm font-medium ${(row.profitPercent || 0) >= 0 ? "text-green-400" : "text-red-400"}`}>{(row.spendUnavailable || row.profitUnavailable || row.topUpCharge === null || row.platformFee === null) ? "—" : `${(row.profitPercent || 0).toFixed(2)}%`}</td>
                    <td className={`px-4 py-3 text-right text-sm font-medium ${row.roas >= 1 ? "text-green-400" : row.roas > 0 ? "text-amber-400" : "text-white/30"}`}>{row.roas > 0 ? row.roas.toFixed(2) : "-"}</td>
                    <td className="px-4 py-3 text-right text-sm text-white/80">{row.bundlePurchases}</td>
                    <td className="px-4 py-3 text-right text-sm text-white/60">{row.transactionCount}</td>
                  </ProfitColumnRow>
                ))
            )}
            <ProfitColumnRow className="border-t-2 border-white/20 bg-white/10 font-semibold">
              <td className="px-4 py-3 text-sm text-white">TABLE TOTAL</td><td />
              <td className="px-4 py-3 text-right text-sm text-green-400">{formatCurrency(tableTotals.grossRevenue)}</td>
              <td className="px-4 py-3 text-right text-sm text-red-400">-{formatCurrency(tableTotals.refundAmount)}</td>
              <td className="px-4 py-3 text-right text-sm text-green-400">{formatCurrency(tableTotals.revenue)}</td>
              <td className="px-4 py-3 text-right text-sm text-red-400/70">{financialAmount(costsUnavailable ? null : tableTotals.adsCostUSD, tableTotals.financialBounds?.adsCostUSD, true)}</td>
              {!astroMap && (<td className="px-4 py-3 text-right text-sm text-red-400">{financialAmount(costsUnavailable ? null : tableTotals.adsCostINR, tableTotals.financialBounds?.adsCostINR)}</td>)}
              {!astroMap && (<td className="px-4 py-3 text-right text-sm text-amber-400">{financialAmount(profitUnavailable ? null : tableTotals.gst, tableTotals.financialBounds?.gst)}</td>)}
              {!astroMap && (<td className="px-4 py-3 text-right text-sm text-red-300">{financialAmount(tableTotals.topUpCharge, undefined)}</td>)}
              <td className="px-4 py-3 text-right text-sm text-red-300">{financialAmount(tableTotals.platformFee, undefined)}</td>
              {showAccountBalance && renderBalanceTotalCell()}
              <td className={`px-4 py-3 text-right text-sm ${tableTotals.netRevenue >= 0 ? "text-green-400" : "text-red-400"}`}>{financialAmount(adjustedProfitUnavailable ? null : tableTotals.netRevenue, adjustedProfitUnavailable ? undefined : tableTotals.financialBounds?.netRevenue)}</td>
              <td className={`px-4 py-3 text-right text-sm ${tableTotals.profitPercent >= 0 ? "text-green-400" : "text-red-400"}`}>{adjustedProfitUnavailable ? "—" : `${tableTotals.profitPercent.toFixed(2)}%`}</td>
              <td className={`px-4 py-3 text-right text-sm ${tableTotals.roas >= 1 ? "text-green-400" : "text-amber-400"}`}>{profitUnavailable ? "—" : tableTotals.roas > 0 ? tableTotals.roas.toFixed(2) : "-"}</td>
              <td className="px-4 py-3 text-right text-sm text-white">{tableTotals.bundlePurchases}</td>
              <td className="px-4 py-3 text-right text-sm text-white">{tableTotals.transactionCount}</td>
            </ProfitColumnRow>
            {overallTotals && (
              <ProfitColumnRow className="border-t border-primary/30 bg-primary/15 font-bold">
                <td className="px-4 py-3 text-sm text-white">OVERALL TOTAL</td><td />
                <td className="px-4 py-3 text-right text-sm text-green-400">{formatCurrency(overallTotals.grossRevenue)}</td>
                <td className="px-4 py-3 text-right text-sm text-red-400">-{formatCurrency(overallTotals.refundAmount)}</td>
                <td className="px-4 py-3 text-right text-sm text-green-400">{formatCurrency(overallTotals.revenue)}</td>
                <td className="px-4 py-3 text-right text-sm text-red-400/70">{financialAmount(costsUnavailable ? null : overallTotals.adsCostUSD, overallTotals.financialBounds?.adsCostUSD, true)}</td>
                {!astroMap && (<td className="px-4 py-3 text-right text-sm text-red-400">{financialAmount(costsUnavailable ? null : overallTotals.adsCostINR, overallTotals.financialBounds?.adsCostINR)}</td>)}
                {!astroMap && (<td className="px-4 py-3 text-right text-sm text-amber-400">{financialAmount(profitUnavailable ? null : overallTotals.gst, overallTotals.financialBounds?.gst)}</td>)}
                {!astroMap && (<td className="px-4 py-3 text-right text-sm text-red-300">{financialAmount(overallTotals.topUpCharge, undefined)}</td>)}
              <td className="px-4 py-3 text-right text-sm text-red-300">{financialAmount(overallTotals.platformFee, undefined)}</td>
                {showAccountBalance && renderBalanceTotalCell()}
                <td className={`px-4 py-3 text-right text-sm ${overallTotals.netRevenue >= 0 ? "text-green-400" : "text-red-400"}`}>{financialAmount(adjustedProfitUnavailable ? null : overallTotals.netRevenue, adjustedProfitUnavailable ? undefined : overallTotals.financialBounds?.netRevenue)}</td>
                <td className={`px-4 py-3 text-right text-sm ${overallTotals.profitPercent >= 0 ? "text-green-400" : "text-red-400"}`}>{adjustedProfitUnavailable ? "—" : `${overallTotals.profitPercent.toFixed(2)}%`}</td>
                <td className={`px-4 py-3 text-right text-sm ${overallTotals.roas >= 1 ? "text-green-400" : "text-amber-400"}`}>{profitUnavailable ? "—" : overallTotals.roas > 0 ? overallTotals.roas.toFixed(2) : "-"}</td>
                <td className="px-4 py-3 text-right text-sm text-white">{overallTotals.bundlePurchases}</td>
                <td className="px-4 py-3 text-right text-sm text-white">{overallTotals.transactionCount}</td>
              </ProfitColumnRow>
            )}
          </tbody>
        </DraggableProfitTable>
      </div>
      </section>
    );
  };

  return (
    <div className="space-y-4">
      {/* Filters shared by all Google account sections. */}
      {!hideControls && <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            {adSource === "google" ? <GoogleProfitReportingDay funnel="astrorekha" /> : <>
            <div className="mb-1 flex items-center gap-1.5">
              <label htmlFor="profit-reporting-day" className="text-white/50 text-xs">Reporting day · IST</label>
              <details className="relative">
                <summary aria-label="About reporting ranges" title="About reporting ranges" className="flex cursor-pointer list-none rounded-full text-white/40 hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 [&::-webkit-details-marker]:hidden">
                  <Info className="h-3.5 w-3.5" aria-hidden="true" />
                </summary>
                <div className="absolute -left-32 top-6 z-30 w-72 rounded-xl border border-white/15 bg-[#20283a] p-3 text-xs leading-relaxed text-white/70 shadow-xl">
                  {astroMap ? "Sales and selected campaign spend use the same IST reporting day. Switch between midnight and the 11:30 AM business-day cutoff." : "Google reports costs by whole hours. When a reporting day cuts a paid hour, the table shows a possible minimum–maximum range. Exact figures are used whenever available. Percentages and ROAS stay blank for affected rows."}
                </div>
              </details>
            </div>
            <select id="profit-reporting-day" value={dayMode}
              onChange={(event) => setDayMode(event.target.value as ProfitSheetDayMode)}
              className="bg-[#1A2235] border border-white/10 rounded-lg px-3 py-2 text-white text-sm">
              <option value="calendar_ist">Midnight · 12:00 AM–11:59 PM</option>
              <option value="business_1130_ist">11:30 AM–11:29 AM next day</option>
            </select>
              </>}
          </div>
          <div ref={calendarDropdownRef} className="relative">
            <label className="text-white/50 text-xs mb-1 block">Custom Range</label>
            <button
              onClick={() => setIsCalendarOpen((prev) => !prev)}
              className="px-3 py-2 rounded-lg text-sm border bg-white/5 border-white/10 text-white/70 hover:bg-white/10 transition-colors"
            >
              {activeRangeButtonLabel}
            </button>
            {isCalendarOpen && (
              <div className="absolute left-0 top-[calc(100%+8px)] z-50 w-[92vw] sm:w-[680px] max-w-[92vw] rounded-2xl border border-white/15 bg-[#1A2235] shadow-2xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-white/80 text-sm font-medium">Custom Range</p>
                  <button
                    onClick={() => setIsCalendarOpen(false)}
                    className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors"
                    aria-label="Close custom range picker"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center justify-between mb-3">
                  <button
                    onClick={() =>
                      setCalendarMonthStart((prev) => shiftMonthStartUtcDate(prev, -1))
                    }
                    className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors"
                    aria-label="Previous month"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <p className="text-white text-sm font-medium">Select Date Range</p>
                  <button
                    onClick={() =>
                      setCalendarMonthStart((prev) => shiftMonthStartUtcDate(prev, 1))
                    }
                    disabled={secondCalendarMonthStart.getTime() >= maxMonthStart.getTime()}
                    className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    aria-label="Next month"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                  <div>
                    <p className="text-white/75 text-sm font-medium mb-2">{primaryMonthLabel}</p>
                    {renderCalendarGrid(primaryCalendarCells)}
                  </div>
                  <div>
                    <p className="text-white/75 text-sm font-medium mb-2">{secondaryMonthLabel}</p>
                    {renderCalendarGrid(secondaryCalendarCells)}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-white/50 text-xs mb-1 block">Start Date (type)</label>
                    <input
                      type="date"
                      value={pickerStartDate}
                      min={profitMinRangeStart}
                      max={maxSelectableBusinessDate}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (!raw) {
                          setPickerStartDate("");
                          setPickerEndDate("");
                          return;
                        }
                        const nextStart = clampToAllowedDate(raw);
                        setPickerStartDate(nextStart);
                        if (pickerEndDate && pickerEndDate < nextStart) {
                          setPickerEndDate("");
                        }
                        setCalendarMonthStart(getMonthStartUtcDate(nextStart));
                      }}
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-primary/50"
                    />
                  </div>
                  <div>
                    <label className="text-white/50 text-xs mb-1 block">End Date (type)</label>
                    <input
                      type="date"
                      value={pickerEndDate}
                      min={profitMinRangeStart}
                      max={maxSelectableBusinessDate}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (!raw) {
                          setPickerEndDate("");
                          return;
                        }
                        const nextEnd = clampToAllowedDate(raw);
                        setPickerEndDate(nextEnd);
                        if (!pickerStartDate) {
                          setPickerStartDate(nextEnd);
                        }
                        setCalendarMonthStart(getMonthStartUtcDate(nextEnd));
                      }}
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-primary/50"
                    />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-white/60">
                    Selected: <span className="text-white/90">{selectedRangeLabel}</span>
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setPickerStartDate(startDate);
                        setPickerEndDate(endDate);
                      }}
                      className="px-3 py-1.5 text-xs rounded-md bg-white/10 hover:bg-white/20 text-white/80 transition-colors"
                    >
                      Reset
                    </button>
                    <button
                      onClick={applyCustomRange}
                      disabled={!pickerStartDate}
                      className="px-3 py-1.5 text-xs rounded-md bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 transition-colors disabled:opacity-50"
                    >
                      Apply Range
                    </button>
                  </div>
                </div>
              </div>
	            )}
	          </div>
	          <div ref={specificDaysDropdownRef} className="relative">
	            <label className="text-white/50 text-xs mb-1 block">Specific Days</label>
	            <button
	              onClick={() => {
	                setSpecificDaysMonthStart(
	                  getMonthStartUtcDate(
	                    selectedDates[selectedDates.length - 1] || endDate || startDate || maxSelectableBusinessDate
	                  )
	                );
	                setIsSpecificDaysOpen((prev) => !prev);
	              }}
	              className={`px-3 py-2 rounded-lg text-sm border transition-colors ${
	                selectedDates.length > 0
	                  ? "bg-primary/15 border-primary/40 text-primary"
	                  : "bg-white/5 border-white/10 text-white/70 hover:bg-white/10"
	              }`}
	            >
	              {selectedDates.length > 0 ? `${selectedDates.length} days selected` : "Pick Days"}
	            </button>
	            {isSpecificDaysOpen && (
	              <div className="absolute left-0 top-[calc(100%+8px)] z-50 w-[92vw] sm:w-[680px] max-w-[92vw] rounded-2xl border border-white/15 bg-[#1A2235] shadow-2xl p-4">
	                <div className="flex items-center justify-between mb-3">
	                  <p className="text-white/80 text-sm font-medium">Specific Days</p>
	                  <button
	                    onClick={() => setIsSpecificDaysOpen(false)}
	                    className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors"
	                    aria-label="Close specific days picker"
	                  >
	                    <X className="w-4 h-4" />
	                  </button>
	                </div>
	                <div className="flex items-center justify-between mb-3">
	                  <button
	                    onClick={() =>
	                      setSpecificDaysMonthStart((prev) => shiftMonthStartUtcDate(prev, -1))
	                    }
	                    className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors"
	                    aria-label="Previous month"
	                  >
	                    <ChevronLeft className="w-4 h-4" />
	                  </button>
	                  <p className="text-white text-sm font-medium">Select Individual Dates</p>
	                  <button
	                    onClick={() =>
	                      setSpecificDaysMonthStart((prev) => shiftMonthStartUtcDate(prev, 1))
	                    }
	                    disabled={specificSecondCalendarMonthStart.getTime() >= maxMonthStart.getTime()}
	                    className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
	                    aria-label="Next month"
	                  >
	                    <ChevronRight className="w-4 h-4" />
	                  </button>
	                </div>
	                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
	                  <div>
	                    <p className="text-white/75 text-sm font-medium mb-2">{specificPrimaryMonthLabel}</p>
	                    {renderSpecificDaysCalendarGrid(specificPrimaryCalendarCells)}
	                  </div>
	                  <div>
	                    <p className="text-white/75 text-sm font-medium mb-2">{specificSecondaryMonthLabel}</p>
	                    {renderSpecificDaysCalendarGrid(specificSecondaryCalendarCells)}
	                  </div>
	                </div>
	                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
	                  <div className="min-w-0 flex-1">
	                    <p className="text-xs text-white/60 mb-2">
	                      Selected:{" "}
	                      <span className="text-white/90">
	                        {selectedDates.length > 0 ? `${selectedDates.length} day${selectedDates.length === 1 ? "" : "s"}` : "No dates selected"}
	                      </span>
	                    </p>
	                    {selectedDates.length > 0 && (
	                      <div className="flex flex-wrap gap-1.5">
	                        {selectedDates.map((date) => (
	                          <button
	                            key={date}
	                            onClick={() => toggleSpecificDate(date)}
	                            className="rounded-full bg-primary/15 px-2 py-1 text-xs text-primary hover:bg-primary/25 transition-colors"
	                            title="Click to remove"
	                          >
	                            {formatCalendarDateShort(date)}
	                          </button>
	                        ))}
	                      </div>
	                    )}
	                  </div>
	                  <div className="flex items-center gap-2">
	                    <button
	                      onClick={clearSpecificDates}
	                      disabled={selectedDates.length === 0}
	                      className="px-3 py-1.5 text-xs rounded-md bg-white/10 hover:bg-white/20 text-white/80 transition-colors disabled:opacity-40"
	                    >
	                      Clear
	                    </button>
	                    <button
	                      onClick={() => setIsSpecificDaysOpen(false)}
	                      className="px-3 py-1.5 text-xs rounded-md bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 transition-colors"
	                    >
	                      Done
	                    </button>
	                  </div>
	                </div>
	              </div>
	            )}
	          </div>
	          <div>
	            <label className="text-white/50 text-xs mb-1 block">Period</label>
	            <select
              value={periodFilter}
              onChange={(e) => applyPeriodRange(e.target.value)}
              className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-primary/50"
            >
              <option value="thisMonth">This Month</option>
              <option value="q1">Q1 (Jan–Mar)</option>
              <option value="q2">Q2 (Apr–Jun)</option>
              <option value="q3">Q3 (Jul–Sep)</option>
              <option value="q4">Q4 (Oct–Dec)</option>
              <option value="month-01">January</option>
              <option value="month-02">February</option>
              <option value="month-03">March</option>
              <option value="month-04">April</option>
              <option value="month-05">May</option>
              <option value="month-06">June</option>
              <option value="month-07">July</option>
              <option value="month-08">August</option>
              <option value="month-09">September</option>
              <option value="month-10">October</option>
              <option value="month-11">November</option>
              <option value="month-12">December</option>
            </select>
          </div>
          <div>
            <label className="text-white/50 text-xs mb-1 block">ROAS Filter</label>
            <select
              value={roasFilter}
              onChange={(e) => setRoasFilter(e.target.value)}
              className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-primary/50"
            >
              <option value="all">All</option>
              <option value="positive">{normalIndia ? "ROAS > 1" : "Profitable (ROAS > 1)"}</option>
              <option value="negative">{normalIndia ? "ROAS ≤ 1" : "Loss (ROAS ≤ 1)"}</option>
              <option value="noads">No Ads</option>
            </select>
          </div>
          {!astroMap && (<div>
            <label className="text-white/50 text-xs mb-1 block">USD to INR Rate</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.01"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                className="w-20 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-primary/50"
                placeholder="85.00"
              />
              <button
                onClick={() => {
                  const rate = parseFloat(exchangeRate);
                  if (rate > 0) onRefreshWithRate(rate);
                }}
                disabled={loading || !!syncProgress}
                className="px-3 py-2 bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 text-sm rounded-lg transition-colors disabled:opacity-50"
              >
                Apply
              </button>
            </div>
          </div>)}
          <button
            onClick={onRefresh}
            disabled={loading || !!syncProgress || !!gstRefreshProgress}
            aria-live="polite"
            className="px-4 py-2 bg-primary hover:bg-primary/80 text-white text-sm rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading || syncProgress ? "animate-spin" : ""}`} />
            {syncProgress || "Refresh"}
          </button>
          {missingGstDates.length > 0 && <button
            type="button"
            onClick={() => void refreshMissingGst()}
            disabled={loading || !!syncProgress || !!gstRefreshProgress}
            className="px-4 py-2 rounded-lg bg-amber-500/20 text-amber-200 text-sm hover:bg-amber-500/30 disabled:opacity-50"
          >
            {gstRefreshProgress || `Update GST for ${missingGstDates.length} day${missingGstDates.length === 1 ? "" : "s"}`}
          </button>}
        </div>
        {gstRefreshError && <p role="alert" className="mt-3 text-xs text-red-300">{gstRefreshError}</p>}
	        <p className="text-white/30 text-xs mt-3">
	          {adSource === "google" ? "Astro India · midnight–11:59 PM IST. Sales and spend use the same account day." : dayMode === "calendar_ist" ? "Reporting day: midnight–11:59 PM IST." : "Reporting day: 11:30 AM IST–11:29 AM IST the next day."}
	        </p>
            {data.some(row => row.retainedAt) && <p className="mt-1 text-xs text-white/50">Google is updating. Marked rows and totals include saved figures from the times shown.</p>}
            {refreshing && <p className="mt-1 text-xs text-cyan-300">Showing saved data · refreshing in the background…</p>}
            {fetchedAt && <p className="mt-1 text-xs text-white/40">Updated {new Date(fetchedAt).toLocaleString("en-IN", {timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit"})} IST</p>}
	        {selectedDates.length > 0 && (
	          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/10 px-3 py-2">
	            <span className="text-xs font-medium text-primary">Showing specific days:</span>
	            {selectedDates.map((date) => (
	              <button
	                key={date}
	                onClick={() => toggleSpecificDate(date)}
	                className="rounded-full bg-white/10 px-2 py-1 text-xs text-white/80 hover:bg-white/20 transition-colors"
	                title="Click to remove"
	              >
	                {formatCalendarDateShort(date)}
	              </button>
	            ))}
	            <button
	              onClick={clearSpecificDates}
	              className="ml-auto rounded-md bg-white/10 px-2 py-1 text-xs text-white/70 hover:bg-white/20 transition-colors"
	            >
	              Clear
	            </button>
	          </div>
	        )}
	      </div>}
      {accountLabel && <div><h2 className="text-lg font-semibold">{accountLabel}</h2><p className="mt-1 text-xs text-white/50">Astro India campaigns only · midnight–11:59 PM IST. Astro USA main-campaign sales and spend are in the US AstroRekha Google profit sheet.</p></div>}
      {actionableError && (
        <div role="alert" className="rounded-xl p-3 text-sm border bg-red-500/10 border-red-500/30 text-red-300">
          {actionableError}
        </div>
      )}


      {showCombinedTotals && (
        <>
          <div>
            <h2 className="text-sm font-semibold text-white">Combined Total</h2>
            <p className="mt-0.5 text-xs text-white/45">All selected dates across both GST periods</p>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Total Received</p>
          <p className="text-green-400 text-xl font-bold">{formatCurrency(totals.grossRevenue)}</p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Total Orders</p>
          <p className="text-white text-xl font-bold">{totals.transactionCount}</p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Refund Amount</p>
          <p className="text-red-400 text-xl font-bold">-{formatCurrency(totals.refundAmount)}</p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Revenue After Refunds</p>
          <p className="text-green-400 text-xl font-bold">{formatCurrency(totals.revenue)}</p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Combined GST</p>
          <p className="text-amber-400 text-xl font-bold">{financialAmount(profitUnavailable ? null : totals.gst, totals.financialBounds?.gst)}</p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Ads Cost (USD)</p>
          <p className="text-red-400/70 text-lg font-bold">{financialAmount(costsUnavailable ? null : totals.adsCostUSD, totals.financialBounds?.adsCostUSD, true)}</p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Ads Cost (INR)</p>
          <p className="text-red-400 text-xl font-bold">{financialAmount(costsUnavailable ? null : totals.adsCostINR, totals.financialBounds?.adsCostINR)}</p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Profit</p>
          <p className={`text-xl font-bold ${totals.netRevenue >= 0 ? "text-green-400" : "text-red-400"}`}>
            {financialAmount(adjustedProfitUnavailable ? null : totals.netRevenue, adjustedProfitUnavailable ? undefined : totals.financialBounds?.netRevenue)}
          </p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Overall Profit %</p>
          <p className={`text-xl font-bold ${totals.profitPercent >= 0 ? "text-green-400" : "text-red-400"}`}>
            {adjustedProfitUnavailable ? "—" : `${totals.profitPercent.toFixed(2)}%`}
          </p>
        </div>
        <div className="bg-[#1A2235] rounded-xl p-4 border border-white/10 min-w-0">
          <p className="text-white/50 text-xs mb-1">Overall ROAS</p>
          <p className={`text-xl font-bold ${totals.roas >= 1 ? "text-green-400" : totals.roas > 0 ? "text-amber-400" : "text-white/40"}`}>
            {profitUnavailable ? "—" : totals.roas > 0 ? totals.roas.toFixed(2) : "-"}
          </p>
        </div>
          </div>
        </>
      )}

      {hideTable ? null : loading ? (
        <div className="flex items-center justify-center rounded-xl border border-white/10 bg-[#1A2235] py-12">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
          <span className="ml-2 text-white/60">Loading profit sheet...</span>
        </div>
      ) : normalIndia ? (
        <IndiaNormalProfitTable
          data={selectedRows.map(row => normalIndiaRow(row,adSource))}
          preferenceKey={`india:${adSource}:net-revenue-v1`}
          dayMode={adSource === "google" ? "calendar_ist" : dayMode}
          roasFilter={roasFilter}
        />
      ) : (
        <>
          {hasLegacyDateSelection && renderProfitTable({
            title: "Profit Sheet — Through 30 September 2026",
            subtitle: "All selected reporting dates up to and including 30 September 2026",
            gstLabel: "18%",
            rows: legacyRows,
            tableTotals: legacyTotals,
          })}
          {hasCurrentDateSelection && renderProfitTable({
            title: astroMap ? "Profit Sheet — From 16 December 2026" : "Profit Sheet — From 1 October 2026",
            subtitle: astroMap ? "All selected Astro Map reporting dates" : "All selected reporting dates from 1 October 2026 onward",
            gstLabel: "18%",
            rows: currentRows,
            tableTotals: currentTotals,
            overallTotals: showCombinedTotals ? totals : undefined,
            showAccountBalance: true,
          })}
        </>
      )}
    </div>
  );
}

