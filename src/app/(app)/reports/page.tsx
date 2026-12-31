"use client";
import { sessionHints } from "@/lib/session-storage";
import {accountWesternSigns} from "@/lib/account-zodiac-client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { ChevronRight, Star, Sun, Moon, Sparkles, Loader2, Lock, MessageCircle, Lightbulb, CheckCircle, XCircle, Clock, Hash } from "lucide-react";
import Image from "next/image";
import { advisorBrand } from "@/lib/advisor-brand";
import { useCustomerCommerce } from "@/hooks/useCustomerCommerce";
import { getZodiacSign, getZodiacSymbol, getZodiacColor } from "@/lib/astrology-api";
import { extractStoredSignName } from "@/lib/zodiac-utils";
import { useOnboardingStore } from "@/lib/onboarding-store";
import { useUserStore, UnlockedFeatures } from "@/lib/user-store";
import { UpsellPopup } from "@/components/UpsellPopup";
import { TrialStatusBanner } from "@/components/TrialStatusBanner";
import { supabase } from "@/lib/supabase";
import { UserAvatar, cacheUserInfo } from "@/components/UserAvatar";
import { BirthChartTimer } from "@/components/BirthChartTimer";
import { isCustomerReportVisible } from "@/lib/customer-report-visibility";
import { resolveStoredUserSession } from "@/lib/session-recovery";

// Removed unused DailyData interface - these API calls were failing and not displayed in UI

interface DailyInsights {
  daily_tip: string;
  dos: string[];
  donts: string[];
  lucky_time: string;
  lucky_number: number;
  lucky_color: string;
  mood: string;
  sun_sign?: string;
  moon_sign?: string;
  rising_sign?: string;
  current_dasha?: string;
}

const VASTU_GUIDE_VISIBLE_MS = 24 * 60 * 60 * 1000;

function shouldHideVastuGuideCard(purchasedAt: string | null): boolean {
  if (!purchasedAt) return false;
  const purchasedTime = new Date(purchasedAt).getTime();
  if (!Number.isFinite(purchasedTime)) return false;
  return Date.now() - purchasedTime >= VASTU_GUIDE_VISIBLE_MS;
}

export default function DashboardPage() {
  const router = useRouter();
  const commerce = useCustomerCommerce();
  const advisor = advisorBrand(commerce.ready && commerce.data?.rekha === true);
  const [userZodiac, setUserZodiac] = useState({ sign: "Aries", symbol: "♈", color: "from-red-500 to-orange-500" });
  const [upsellPopup, setUpsellPopup] = useState<{ isOpen: boolean; feature: keyof UnlockedFeatures | null }>({
    isOpen: false,
    feature: null,
  });
  const [userName, setUserName] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [birthChartTimerActive, setBirthChartTimerActive] = useState(false);
  const [birthChartTimerStartedAt, setBirthChartTimerStartedAt] = useState<string | null>(null);
  const [birthChartTimerExpired, setBirthChartTimerExpired] = useState(false);
  const [dailyInsights, setDailyInsights] = useState<DailyInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [expandedCard, setExpandedCard] = useState<string | null>(null);
  const [vastuGuidePurchasedAt, setVastuGuidePurchasedAt] = useState<string | null>(null);
  const [hideVastuGuideCard, setHideVastuGuideCard] = useState(false);

  // Get sun sign from onboarding store as fallback
  const { birthMonth: storeBirthMonth, birthDay: storeBirthDay, sunSign: storeSunSign } = useOnboardingStore();
  
  // Get unlocked features from user store
  const { unlockedFeatures, birthChartGenerating, birthChartReady, syncFromServer, unlockFeature } = useUserStore();

  useEffect(() => {
    loadUserZodiac();
  }, []);

  useEffect(() => {
    fetchDailyInsightsV2();
  }, []);

  useEffect(() => {
    if (!unlockedFeatures.vastuShastraGuide) {
      setHideVastuGuideCard(false);
      return;
    }

    setHideVastuGuideCard(shouldHideVastuGuideCard(vastuGuidePurchasedAt));

    if (!vastuGuidePurchasedAt) return;
    const purchasedTime = new Date(vastuGuidePurchasedAt).getTime();
    if (!Number.isFinite(purchasedTime)) return;

    const remainingMs = VASTU_GUIDE_VISIBLE_MS - (Date.now() - purchasedTime);
    if (remainingMs <= 0) return;

    const timeout = window.setTimeout(() => {
      setHideVastuGuideCard(true);
    }, remainingMs);

    return () => window.clearTimeout(timeout);
  }, [unlockedFeatures.vastuShastraGuide, vastuGuidePurchasedAt]);

  const loadUserZodiac = async () => {
    try {
      const sessionUser = await resolveStoredUserSession();
      const userId = sessionUser?.id;

      if (userId) {
        const userData = sessionUser;

        if (userData) {
          if (userData.name) setUserName(userData.name);
          if (userData.email) setUserEmail(userData.email);
          cacheUserInfo(userData.name, userData.email);
          
          syncFromServer({
            unlockedFeatures: userData.unlocked_features,
            palmReading: userData.palm_reading,
            birthChart: userData.birth_chart,
            compatibilityTest: userData.compatibility_test,
            prediction2026: userData.prediction_2026,
            soulmateSketch: userData.soulmate_sketch,
            futurePartnerReport: userData.future_partner_report,
            vastuShastraGuide: userData.vastu_shastra_guide,
            auraColorReport: userData.aura_color_report,
            pastLifeReport: userData.past_life_report,
            numerologyReport: userData.numerology_report,
            spiritAnimalReport: userData.spirit_animal_report,
            coins: userData.coins,
            purchasedBundle: userData.bundle_purchased || null,
          });
          
          if (userData.birth_chart_timer_active !== undefined) {
            setBirthChartTimerActive(userData.birth_chart_timer_active);
          }
          if (userData.birth_chart_timer_started_at) {
            setBirthChartTimerStartedAt(userData.birth_chart_timer_started_at);
          }

          if (userData.unlocked_features?.vastuShastraGuide) {
            loadVastuGuidePurchaseTime(userId, userData.email || null);
          }
          
          const westernSigns = await accountWesternSigns();
          let sunSignName = westernSigns?.sun || extractStoredSignName(userData.sun_sign);

          if (!sunSignName && userId) {
            try {
              const { data: profile } = await supabase.from("user_profiles").select("sun_sign").eq("id", userId).maybeSingle();
              if (profile) {
                sunSignName = extractStoredSignName(profile.sun_sign);
              }
            } catch (profileErr) {
              console.error("Error reading user_profiles:", profileErr);
            }
          }

          if (!sunSignName && userData.birth_month && userData.birth_day) {
            sunSignName = getZodiacSign(Number(userData.birth_month), Number(userData.birth_day));
          }

          if (sunSignName) {
            setUserZodiac({
              sign: sunSignName,
              symbol: getZodiacSymbol(sunSignName),
              color: getZodiacColor(sunSignName),
            });
            
            const storedEmail = sessionHints.getItem("astrorekha_email");
            if (storedEmail && !userEmail) {
              setUserEmail(storedEmail);
            }
            
            return;
          }
        }
      }
      
      // Also try to get email from localStorage as fallback
      const storedEmail = sessionHints.getItem("astrorekha_email");
      if (storedEmail && !userEmail) {
        setUserEmail(storedEmail);
      }
    } catch (error) {
      console.error("Error loading user zodiac:", error);
      setUserZodiac({sign:"Unavailable",symbol:"✦",color:"from-slate-500 to-slate-700"});
      return;
    }
    
    // Fallback to onboarding store sun sign or calculate from birth date
    // This only runs if Supabase fetch failed or user not found
    if (storeSunSign?.name) {
      setUserZodiac({
        sign: storeSunSign.name,
        symbol: getZodiacSymbol(storeSunSign.name),
        color: getZodiacColor(storeSunSign.name),
      });
    } else if (storeBirthMonth && storeBirthDay) {
      // Calculate sun sign from birth date
      const month = Number(storeBirthMonth);
      const day = Number(storeBirthDay);
      const sign = getZodiacSign(month, day);
      setUserZodiac({
        sign,
        symbol: getZodiacSymbol(sign),
        color: getZodiacColor(sign),
      });
    }
  };

  const loadVastuGuidePurchaseTime = async (userId: string, email?: string | null) => {
    const normalizedEmail = email?.trim().toLowerCase() || sessionHints.getItem("astrorekha_email") || "";
    const itemFilter = [
      "bundle_id.eq.vastu-shastra-guide",
      "bundle_id.eq.report-vastu-shastra-guide",
      "bundle_id.ilike.%vastu-shastra-guide%",
      "feature.eq.vastuShastraGuide",
      "feature.ilike.%vastuShastraGuide%",
    ].join(",");

    try {
      let query = supabase
        .from("payments")
        .select("created_at, fulfilled_at")
        .in("payment_status", ["paid", "success", "captured"])
        .or(itemFilter)
        .order("created_at", { ascending: false })
        .limit(1);

      if (userId) {
        query = query.eq("user_id", userId);
      } else if (normalizedEmail) {
        query = query.eq("customer_email", normalizedEmail).is("account_reset_at", null);
      }

      const { data } = await query.maybeSingle();
      setVastuGuidePurchasedAt(data?.fulfilled_at || data?.created_at || null);
    } catch (error) {
      console.error("Failed to load Vastu guide purchase time:", error);
      setVastuGuidePurchasedAt(null);
    }
  };


  const fetchDailyInsightsV2 = async () => {
    try {
      setInsightsLoading(true);
      const sessionUser = await resolveStoredUserSession();
      const userId = sessionUser?.id;
      if (!userId) return;

      const response = await fetch(`/api/horoscope/daily-insights-v2?userId=${userId}`);
      if (response.ok) {
        const result = await response.json();
        if (result.success && result.data) {
          setDailyInsights(result.data);
        }
      }
    } catch (error) {
      console.error("Failed to fetch daily insights:", error);
    } finally {
      setInsightsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0f] flex items-center justify-center">
      {/* Trial/Payment Status Banner */}
      <TrialStatusBanner />
      
      <div className="w-full max-w-md h-screen bg-[#0A0E1A] overflow-hidden shadow-2xl shadow-black/50 flex flex-col">
        {/* Header */}
        <div className="sticky top-0 z-40 bg-[#0A0E1A]/95 backdrop-blur-sm border-b border-white/10">
          <div className="flex items-center justify-between px-4 py-3">
            <button
              onClick={() => router.push("/profile")}
              className="hover:opacity-80 transition-opacity"
            >
              <UserAvatar name={userName} email={userEmail} size="md" />
            </button>
            <h1 className="text-white text-xl font-semibold">Dashboard</h1>
            <div className="w-10" />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="px-4 py-4 space-y-6 pb-24">
            {/* Chat with Elysia */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="relative bg-gradient-to-br from-purple-600/20 via-pink-500/20 to-purple-600/20 rounded-2xl p-5 border-2 border-purple-500/30 cursor-pointer hover:border-purple-500/50 transition-all overflow-hidden group"
              onClick={() => router.push("/chat")}
            >
              {/* Animated background effect */}
              <div className="absolute inset-0 bg-gradient-to-r from-purple-500/10 via-pink-500/10 to-purple-500/10 opacity-0 group-hover:opacity-100 transition-opacity" />
              
              {/* Sparkle decorations */}
              <div className="absolute top-3 right-3 text-yellow-400 animate-pulse">
                <Sparkles className="w-4 h-4" />
              </div>
              
              <div className="relative flex items-center gap-4">
                <div className="relative flex-shrink-0">
                  {/* Pulsing ring */}
                  <div className="absolute inset-0 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 animate-ping opacity-20" />
                  <div className="relative w-16 h-16 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center shadow-lg shadow-purple-500/50 overflow-hidden">
                    <Image
                      src={advisor.avatar}
                      alt={advisor.name}
                      width={64}
                      height={64}
                      unoptimized
                      className="w-full h-full object-cover"
                      priority
                    />
                  </div>
                  {/* Online indicator */}
                  <div className="absolute bottom-0 right-0 w-4 h-4 bg-green-400 rounded-full border-2 border-[#0A0E1A]" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-white font-bold text-xl mb-1">
                    Chat with {advisor.name}
                  </h3>
                  <p className="text-purple-200/80 text-sm">
                    Your personal cosmic guide & advisor
                  </p>
                </div>
                <ChevronRight className="w-6 h-6 text-purple-300 group-hover:translate-x-1 transition-transform" />
              </div>
            </motion.div>
            
            {/* Today's Cosmic Insights - 3 Cards */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
            >
              <h2 className="text-white font-semibold text-lg mb-3">Today&apos;s Cosmic Insights</h2>
              
              {insightsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 text-white/30 animate-spin" />
                </div>
              ) : dailyInsights ? (
                <div className="grid grid-cols-3 gap-3">
                  {/* Today's Luck Card */}
                  <div
                    onClick={() => setExpandedCard("luck")}
                    className="bg-gradient-to-br from-yellow-500/20 to-amber-600/20 rounded-2xl p-4 border border-yellow-500/20 cursor-pointer hover:border-yellow-500/40 transition-all aspect-square flex flex-col items-center justify-center text-center relative overflow-hidden group"
                  >
                    <div className="absolute top-2 right-2 opacity-20 group-hover:opacity-40 transition-opacity">
                      <Star className="w-8 h-8 text-yellow-400" />
                    </div>
                    <span className="text-3xl mb-2">🍀</span>
                    <p className="text-yellow-400 font-bold text-xs">Today&apos;s Luck</p>
                    <p className="text-yellow-300 text-2xl font-bold mt-1">{dailyInsights.lucky_number}</p>
                  </div>

                  {/* Do's & Don'ts Card */}
                  <div
                    onClick={() => setExpandedCard("dosdonts")}
                    className="bg-gradient-to-br from-emerald-500/20 to-teal-600/20 rounded-2xl p-4 border border-emerald-500/20 cursor-pointer hover:border-emerald-500/40 transition-all aspect-square flex flex-col items-center justify-center text-center relative overflow-hidden group"
                  >
                    <div className="absolute top-2 right-2 opacity-20 group-hover:opacity-40 transition-opacity">
                      <CheckCircle className="w-8 h-8 text-emerald-400" />
                    </div>
                    <span className="text-3xl mb-2">✅</span>
                    <p className="text-emerald-400 font-bold text-xs">Do&apos;s &amp;</p>
                    <p className="text-emerald-400 font-bold text-xs">Don&apos;ts</p>
                  </div>

                  {/* Daily Tip Card */}
                  <div
                    onClick={() => setExpandedCard("tip")}
                    className="bg-gradient-to-br from-purple-500/20 to-violet-600/20 rounded-2xl p-4 border border-purple-500/20 cursor-pointer hover:border-purple-500/40 transition-all aspect-square flex flex-col items-center justify-center text-center relative overflow-hidden group"
                  >
                    <div className="absolute top-2 right-2 opacity-20 group-hover:opacity-40 transition-opacity">
                      <Lightbulb className="w-8 h-8 text-purple-400" />
                    </div>
                    <span className="text-3xl mb-2">💡</span>
                    <p className="text-purple-400 font-bold text-xs">Daily</p>
                    <p className="text-purple-400 font-bold text-xs">Tip</p>
                  </div>
                </div>
              ) : (
                <p className="text-white/30 text-sm text-center py-4">Insights unavailable right now. Check back later!</p>
              )}
            </motion.div>

            {/* Expanded Card Modal */}
            {expandedCard && dailyInsights && (
              <div
                className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-6"
                onClick={() => setExpandedCard(null)}
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="w-full max-w-sm rounded-3xl overflow-hidden"
                  onClick={(e) => e.stopPropagation()}
                >
                  {expandedCard === "luck" && (
                    <div className="bg-gradient-to-br from-[#1A1F2E] to-[#252D3F] p-6 border border-yellow-500/20">
                      <div className="flex items-center gap-3 mb-5">
                        <span className="text-4xl">🍀</span>
                        <h3 className="text-white text-xl font-bold">Today&apos;s Luck</h3>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="bg-yellow-500/10 rounded-xl p-4 text-center border border-yellow-500/20">
                          <p className="text-white/40 text-xs mb-1">Lucky Number</p>
                          <p className="text-yellow-400 text-3xl font-bold">{dailyInsights.lucky_number}</p>
                        </div>
                        <div className="bg-emerald-500/10 rounded-xl p-4 text-center border border-emerald-500/20">
                          <p className="text-white/40 text-xs mb-1">Lucky Color</p>
                          <p className="text-emerald-400 text-lg font-bold">{dailyInsights.lucky_color}</p>
                        </div>
                        <div className="bg-blue-500/10 rounded-xl p-4 text-center border border-blue-500/20">
                          <p className="text-white/40 text-xs mb-1">Lucky Time</p>
                          <p className="text-blue-400 text-sm font-bold">{dailyInsights.lucky_time}</p>
                        </div>
                        <div className="bg-purple-500/10 rounded-xl p-4 text-center border border-purple-500/20">
                          <p className="text-white/40 text-xs mb-1">Mood</p>
                          <p className="text-purple-400 text-lg font-bold">{dailyInsights.mood}</p>
                        </div>
                      </div>
                      <button onClick={() => setExpandedCard(null)} className="w-full mt-5 py-3 bg-white/10 rounded-xl text-white/60 text-sm hover:bg-white/20 transition-colors">Close</button>
                    </div>
                  )}

                  {expandedCard === "dosdonts" && (
                    <div className="bg-gradient-to-br from-[#1A1F2E] to-[#252D3F] p-6 border border-emerald-500/20">
                      <div className="flex items-center gap-3 mb-5">
                        <span className="text-4xl">✅</span>
                        <h3 className="text-white text-xl font-bold">Do&apos;s &amp; Don&apos;ts</h3>
                      </div>
                      <div className="space-y-4">
                        <div className="bg-emerald-500/10 rounded-xl p-4 border border-emerald-500/20">
                          <h4 className="text-emerald-400 font-bold text-sm mb-3 flex items-center gap-2">
                            <CheckCircle className="w-4 h-4" /> Do&apos;s
                          </h4>
                          <ul className="space-y-2">
                            {dailyInsights.dos.map((item, idx) => (
                              <li key={idx} className="text-white/70 text-sm flex items-start gap-2">
                                <span className="text-emerald-400 mt-0.5">&#10003;</span>
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="bg-red-500/10 rounded-xl p-4 border border-red-500/20">
                          <h4 className="text-red-400 font-bold text-sm mb-3 flex items-center gap-2">
                            <XCircle className="w-4 h-4" /> Don&apos;ts
                          </h4>
                          <ul className="space-y-2">
                            {dailyInsights.donts.map((item, idx) => (
                              <li key={idx} className="text-white/70 text-sm flex items-start gap-2">
                                <span className="text-red-400 mt-0.5">&#10007;</span>
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <button onClick={() => setExpandedCard(null)} className="w-full mt-5 py-3 bg-white/10 rounded-xl text-white/60 text-sm hover:bg-white/20 transition-colors">Close</button>
                    </div>
                  )}

                  {expandedCard === "tip" && (
                    <div className="bg-gradient-to-br from-[#1A1F2E] to-[#252D3F] p-6 border border-purple-500/20">
                      <div className="flex items-center gap-3 mb-5">
                        <span className="text-4xl">💡</span>
                        <h3 className="text-white text-xl font-bold">Daily Tip</h3>
                      </div>
                      <div className="bg-purple-500/10 rounded-xl p-5 border border-purple-500/20">
                        <p className="text-white/80 leading-relaxed">
                          {dailyInsights.daily_tip}
                        </p>
                      </div>
                      <p className="text-white/30 text-xs mt-3 text-center">
                        Personalized based on your birth chart
                      </p>
                      <button onClick={() => setExpandedCard(null)} className="w-full mt-5 py-3 bg-white/10 rounded-xl text-white/60 text-sm hover:bg-white/20 transition-colors">Close</button>
                    </div>
                  )}
                </motion.div>
              </div>
            )}

            {/* Daily Horoscope Card */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
              className="relative rounded-2xl overflow-hidden cursor-pointer group border border-white/10"
              onClick={() => router.push("/horoscope")}
            >
              {/* Gradient background */}
              <div className="absolute inset-0 bg-[#1A1F2E]" />
              <div className={`absolute inset-0 bg-gradient-to-br ${userZodiac.color} opacity-50 group-hover:opacity-60 transition-opacity`} />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
              
              {/* Decorative stars */}
              <div className="absolute top-3 right-4 opacity-20">
                <Star className="w-16 h-16 text-white" />
              </div>
              <div className="absolute top-6 right-16 opacity-10">
                <Sparkles className="w-8 h-8 text-white" />
              </div>

              <div className="relative p-5">
                <div className="flex items-start gap-4">
                  <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${userZodiac.color} flex items-center justify-center shadow-lg flex-shrink-0`}>
                    <span className="text-white text-2xl">{userZodiac.symbol}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-white/50 text-xs font-medium uppercase tracking-wider mb-0.5">Your Horoscope</p>
                    <h3 className="text-white font-bold text-lg">{userZodiac.sign}</h3>
                    <p className="text-white/50 text-xs mt-1">
                      {new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 bg-white/10 rounded-full px-3 py-1.5 backdrop-blur-sm">
                    <span className="text-white/70 text-xs font-medium">Read</span>
                    <ChevronRight className="w-3.5 h-3.5 text-white/50" />
                  </div>
                </div>
                
                <div className="flex gap-2 mt-4">
                  {["Daily", "Weekly", "Monthly"].map((label) => (
                    <span key={label} className="bg-white/10 backdrop-blur-sm rounded-full px-3 py-1 text-white/60 text-[11px] font-medium">
                      {label}
                    </span>
                  ))}
                </div>
              </div>
            </motion.div>
            
            {/* Reports from Advisors */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
            >
              <h2 className="text-white font-semibold text-xl mb-4">Reports from Advisors</h2>
              
              <div className="space-y-3">
                {/* Palm Reading Report - Always unlocked with subscription */}
                <div 
                  onClick={() => router.push("/palm-reading")}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-rose-500/30 to-pink-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">🖐️</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Palm Reading Report</h3>
                      <p className="text-white/50 text-xs mt-0.5">Discover your life path & destiny</p>
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>

                {/* Birth Chart Report */}
                <div 
                  className={`bg-[#1A2235] border border-primary/20 transition-colors ${
                    birthChartTimerActive && !birthChartTimerExpired 
                      ? "rounded-2xl" 
                      : "rounded-2xl"
                  }`}
                >
                  <div 
                    onClick={async () => {
                      // Don't allow click if timer is active and not expired
                      if (birthChartTimerActive && !birthChartTimerExpired) {
                        return;
                      }
                      if (unlockedFeatures.birthChart) {
                        if (!birthChartGenerating) {
                          // Deactivate timer when user opens the report (with delay so user doesn't see it disappear)
                          if (birthChartTimerActive) {
                            // Update Supabase to deactivate timer after a delay
                            setTimeout(async () => {
                              setBirthChartTimerActive(false);
                              const userId = sessionHints.getItem("astrorekha_user_id");
                              if (userId) {
                                try {
                                  await supabase.from("users").update({ birth_chart_timer_active: false }).eq("id", userId);
                                } catch (err) {
                                  console.error("Failed to deactivate timer:", err);
                                }
                              }
                            }, 2500);
                          }
                          router.push("/birth-chart");
                        }
                      } else {
                        setUpsellPopup({ isOpen: true, feature: "birthChart" });
                      }
                    }}
                    className={`p-3 relative ${
                      birthChartTimerActive && !birthChartTimerExpired 
                        ? "cursor-not-allowed opacity-70" 
                        : "cursor-pointer hover:bg-white/5"
                    }`}
                  >
                    {!unlockedFeatures.birthChart && (
                      <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                        <Lock className="w-3 h-3 text-white/60" />
                      </div>
                    )}
                    {birthChartGenerating && (
                      <div className="absolute top-2 right-2">
                        <Loader2 className="w-5 h-5 text-primary animate-spin" />
                      </div>
                    )}
                    <div className="flex items-center gap-3">
                      <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-orange-500/30 to-amber-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                        <span className="text-3xl">📊</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-white font-semibold">Birth Chart Report</h3>
                        <p className="text-white/50 text-xs mt-0.5">Your complete astrological blueprint</p>
                        {!unlockedFeatures.birthChart && (
                          <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                            Get Report
                          </button>
                        )}
                        {birthChartGenerating && (
                          <p className="text-white/50 text-xs mt-1">Generating your chart...</p>
                        )}
                      </div>
                      <ChevronRight className="w-6 h-6 text-white/40" />
                    </div>
                  </div>
                  {/* Timer Bar */}
                  {unlockedFeatures.birthChart && birthChartTimerActive && (
                    <div className="bg-gradient-to-r from-amber-500/20 to-orange-500/20 px-4 py-2.5 flex items-center justify-center gap-2 border-t border-primary/20">
                      <BirthChartTimer 
                        startedAt={birthChartTimerStartedAt} 
                        isActive={birthChartTimerActive}
                        onExpire={() => setBirthChartTimerExpired(true)}
                      />
                      {!birthChartTimerExpired && (
                        <span className="text-amber-400/80 text-xs">until your report is ready</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Compatibility Test */}
                <div 
                  onClick={() => {
                    if (unlockedFeatures.compatibilityTest) {
                      router.push("/compatibility");
                    } else {
                      setUpsellPopup({ isOpen: true, feature: "compatibilityTest" });
                    }
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.compatibilityTest && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-pink-500/30 to-rose-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">💕</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Compatibility Test</h3>
                      <p className="text-white/50 text-xs mt-0.5">Find your perfect cosmic match</p>
                      {!unlockedFeatures.compatibilityTest && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>

                {/* Soulmate Sketch */}
                <div
                  onClick={() => {
                    if (unlockedFeatures.soulmateSketch) {
                      router.push("/soulmate-sketch");
                    } else {
                      setUpsellPopup({ isOpen: true, feature: "soulmateSketch" });
                    }
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.soulmateSketch && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-indigo-500/30 to-cyan-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">🎨</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Soulmate Sketch</h3>
                      <p className="text-white/50 text-xs mt-0.5">Personalized AI portrait shaped by your answers</p>
                      {!unlockedFeatures.soulmateSketch && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>

                {/* Future Partner Report */}
                {isCustomerReportVisible("futurePartnerReport", unlockedFeatures) && (
                <div
                  onClick={() => {
                    if (unlockedFeatures.futurePartnerReport) {
                      router.push("/future-partner");
                    } else {
                      setUpsellPopup({ isOpen: true, feature: "futurePartnerReport" });
                    }
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.futurePartnerReport && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-fuchsia-500/30 to-rose-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">💍</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Future Partner Report</h3>
                      <p className="text-white/50 text-xs mt-0.5">Name, marriage year, age and marriage compatibility</p>
                      {!unlockedFeatures.futurePartnerReport && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>
                )}

                {/* Aura Color Quiz */}
                <div
                  onClick={() => {
                    if (unlockedFeatures.auraColorReport) {
                      router.push("/aura-color");
                      return;
                    }
                    setUpsellPopup({ isOpen: true, feature: "auraColorReport" });
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.auraColorReport && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-cyan-500/20 via-fuchsia-500/20 to-amber-400/20 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <img
                        src="/aura-color-quiz.png"
                        alt="Aura Color Quiz"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Aura Color Quiz</h3>
                      <p className="text-white/50 text-xs mt-0.5">Discover your energy color, qualities, and aura pattern</p>
                      {!unlockedFeatures.auraColorReport && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>

                {/* Spirit Animal Report */}
                <div
                  onClick={() => {
                    if (unlockedFeatures.spiritAnimalReport) {
                      router.push("/spirit-animal");
                      return;
                    }
                    setUpsellPopup({ isOpen: true, feature: "spiritAnimalReport" });
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.spiritAnimalReport && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-indigo-500/30 to-purple-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">🐾</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Spirit Animal Report</h3>
                      <p className="text-white/50 text-xs mt-0.5">Reveal the animal guide that reflects your instincts and inner strengths</p>
                      {!unlockedFeatures.spiritAnimalReport && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>

                {/* Witch Archetype Report */}
                <div
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.currentTarget.click(); } }}
                  onClick={() => {
                    if (unlockedFeatures.witchArchetypeReport) {
                      router.push("/witch-archetype");
                      return;
                    }
                    setUpsellPopup({ isOpen: true, feature: "witchArchetypeReport" });
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.witchArchetypeReport && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-indigo-500/30 to-purple-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">✦</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Witch Archetype Report</h3>
                      <p className="text-white/50 text-xs mt-0.5">Discover your symbolic archetype, gifts, and growth practices</p>
                      {!unlockedFeatures.witchArchetypeReport && (
                        <span className="inline-block mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </span>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>

                {/* Astrocartography */}
                <div
                  onClick={() => {
                    if (unlockedFeatures.astrocartographyReport) {
                      router.push("/astrocartography");
                      return;
                    }
                    setUpsellPopup({ isOpen: true, feature: "astrocartographyReport" });
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.astrocartographyReport && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-sky-500/30 via-indigo-500/30 to-emerald-400/25 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">🗺️</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Astrocartography</h3>
                      <p className="text-white/50 text-xs mt-0.5">Find your best places for love, career, home, and growth</p>
                      {!unlockedFeatures.astrocartographyReport && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>

                {/* Past Life Report */}
                {isCustomerReportVisible("pastLifeReport", unlockedFeatures) && (
                <div
                  onClick={() => {
                    if (unlockedFeatures.pastLifeReport) {
                      router.push("/past-life");
                      return;
                    }
                    setUpsellPopup({ isOpen: true, feature: "pastLifeReport" });
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.pastLifeReport && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-amber-400/25 via-fuchsia-500/25 to-violet-600/25 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">🕯️</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Past Life Report</h3>
                      <p className="text-white/50 text-xs mt-0.5">Reveal your past-life archetype, karma, and soul lesson</p>
                      {!unlockedFeatures.pastLifeReport && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>
                )}

                {/* Numerology Report */}
                <div
                  onClick={() => {
                    if (unlockedFeatures.numerologyReport) {
                      router.push("/numerology");
                      return;
                    }
                    setUpsellPopup({ isOpen: true, feature: "numerologyReport" });
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.numerologyReport && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-rose-500/25 via-amber-400/20 to-violet-600/25 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <Hash className="w-8 h-8 text-amber-200" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Numerology Report</h3>
                      <p className="text-white/50 text-xs mt-0.5">Mulank, Bhagyank, name number, remedies, and compatibility</p>
                      {!unlockedFeatures.numerologyReport && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>

                {/* Prediction 2026 Report */}
                {isCustomerReportVisible("prediction2026", unlockedFeatures) && (
                <div 
                  onClick={() => {
                    if (unlockedFeatures.prediction2026) {
                      router.push("/prediction-2026");
                    } else {
                      setUpsellPopup({ isOpen: true, feature: "prediction2026" });
                    }
                  }}
                  className="bg-[#1A2235] rounded-2xl border border-primary/20 p-3 cursor-pointer hover:border-primary/40 transition-colors relative"
                >
                  {!unlockedFeatures.prediction2026 && (
                    <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                      <Lock className="w-3 h-3 text-white/60" />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-indigo-500/30 to-purple-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                      <span className="text-3xl">🔮</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-semibold">Prediction 2026 Report</h3>
                      <p className="text-white/50 text-xs mt-0.5">What the stars hold for your future</p>
                      {!unlockedFeatures.prediction2026 && (
                        <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                          Get Report
                        </button>
                      )}
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/40" />
                  </div>
                </div>
                )}

                {/* Vastu Shastra Guide Ebook */}
                {isCustomerReportVisible("vastuShastraGuide", unlockedFeatures) && !hideVastuGuideCard && (
                  <div
                    onClick={() => {
                      if (!unlockedFeatures.vastuShastraGuide) {
                        setUpsellPopup({ isOpen: true, feature: "vastuShastraGuide" });
                      }
                    }}
                    className={`bg-[#1A2235] rounded-2xl border border-primary/20 p-3 transition-colors relative ${
                      unlockedFeatures.vastuShastraGuide
                        ? "cursor-default"
                        : "cursor-pointer hover:border-primary/40"
                    }`}
                  >
                    {!unlockedFeatures.vastuShastraGuide && (
                      <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center">
                        <Lock className="w-3 h-3 text-white/60" />
                      </div>
                    )}
                    <div className="flex items-center gap-3">
                      <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-blue-500/30 to-indigo-600/30 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/10">
                        <span className="text-3xl">📘</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-white font-semibold">Complete Vastu Shastra Guide Ebook</h3>
                        <p className="text-white/50 text-xs mt-0.5">
                          {unlockedFeatures.vastuShastraGuide
                            ? "Sent via email"
                            : "150+ page PDF guide for home, office, and remedies"}
                        </p>
                        {!unlockedFeatures.vastuShastraGuide && (
                          <button className="mt-1 px-3 py-1 bg-primary/20 text-primary text-xs rounded-full">
                            Get EBook
                          </button>
                        )}
                      </div>
                      {unlockedFeatures.vastuShastraGuide ? (
                        <CheckCircle className="w-6 h-6 text-emerald-400" />
                      ) : (
                        <ChevronRight className="w-6 h-6 text-white/40" />
                      )}
                    </div>
                  </div>
                )}
                
              </div>
            </motion.div>
          </div>
        </div>

        {/* Upsell Popup */}
        {upsellPopup.feature && (
          <UpsellPopup
            isOpen={upsellPopup.isOpen}
            onClose={() => setUpsellPopup({ isOpen: false, feature: null })}
            feature={upsellPopup.feature}
            onPurchase={() => {
              if (upsellPopup.feature === "soulmateSketch") {
                unlockFeature("soulmateSketch");
                router.push("/soulmate-sketch");
                return;
              }
              if (upsellPopup.feature === "futurePartnerReport") {
                unlockFeature("futurePartnerReport");
                router.push("/future-partner");
                return;
              }
              if (upsellPopup.feature === "pastLifeReport") {
                unlockFeature("pastLifeReport");
                router.push("/past-life");
                return;
              }
              if (upsellPopup.feature === "numerologyReport") {
                unlockFeature("numerologyReport");
                router.push("/numerology");
                return;
              }
              if (upsellPopup.feature === "spiritAnimalReport") {
                unlockFeature("spiritAnimalReport");
                router.push("/spirit-animal");
                return;
              }
              if (upsellPopup.feature === "witchArchetypeReport") {
                unlockFeature("witchArchetypeReport");
                router.push("/witch-archetype");
                return;
              }
              if (upsellPopup.feature === "vastuShastraGuide") {
                unlockFeature("vastuShastraGuide");
                setVastuGuidePurchasedAt(new Date().toISOString());
                setHideVastuGuideCard(false);
                setUpsellPopup({ isOpen: false, feature: null });
                return;
              }
              window.location.reload();
            }}
          />
        )}
      </div>
    </div>
  );
}
