import { checked, db, digest } from "./auth";
import { identifier, requireText, SupportError } from "./policy";
import { customerMarket } from "@/lib/customer-market";
import { isStandaloneSoulmatePayment } from "@/lib/admin-order-funnel";
import {
  type BirthDetailsInput,
  getBirthDateIso,
  getBirthTime24,
  normalizeBirthDetailsSnapshot,
} from "@/lib/birth-details";
import { calculateWesternChart } from "@/lib/us-main/western-chart";
import { birthInput, calculateBirth } from "./reports";
import { purchaseBenefits } from "./payments";

const profileFields =
  "id,email,gender,relationship_status,birth_month,birth_day,birth_year,birth_hour,birth_minute,birth_period,birth_place,updated_at";
const birthReports = [
  "birthChart",
  "futurePartnerReport",
  "palmReading",
  "pastLifeReport",
  "astrocartographyReport",
];

async function evidence(customerId: string, paymentId: string) {
  const id = identifier(customerId),
    orderId = identifier(paymentId);
  const market = await customerMarket(id);
  const us = market === "US";
  const [user, profile, order] = (await Promise.all([
    db()
      .from("users")
      .select(profileFields + ",name,unlocked_features")
      .eq("id", id)
      .single()
      .then(checked),
    db()
      .from("user_profiles")
      .select(profileFields + ",knows_birth_time")
      .eq("id", id)
      .maybeSingle()
      .then(checked),
    db()
      .from(us ? "us_main_orders" : "payments")
      .select(
        us
          ? "id,user_id,customer_email,type,payment_status,fulfilled_at,payment_mode,birth_details,fulfillment_features,fulfillment_coins,funnel"
          : "id,user_id,customer_email,type,payment_status,fulfilled_at,payment_mode,birth_details_snapshot,fulfillment_features,fulfillment_coins,feature,bundle_id,is_test,is_internal_order,payu_txn_id",
      )
      .eq("id", orderId)
      .eq("user_id", id)
      .maybeSingle()
      .then(checked),
  ])) as unknown as [
    Record<string, unknown> & { email: string; unlocked_features: Record<string, boolean> | null },
    (Record<string, unknown> & { email: string | null }) | null,
    (Record<string, unknown> & {
      id: string;
      customer_email: string | null;
      payment_status: string;
      birth_details?: BirthDetailsInput | null;
      birth_details_snapshot?: BirthDetailsInput | null;
    }) | null,
  ];
  const email = String(user?.email || "")
    .trim()
    .toLowerCase();
  if (
    !order ||
    !email ||
    email === "customer@astrorekha.com" ||
    order.customer_email?.trim().toLowerCase() !== email ||
    (profile?.email && profile.email.trim().toLowerCase() !== email) ||
    isStandaloneSoulmatePayment(order) ||
    order.id.startsWith("pay_refund_") ||
    order.is_test ||
    order.is_internal_order ||
    order.payment_mode !== "live" ||
    !order.fulfilled_at ||
    !["paid", "success", "captured"].includes(order.payment_status) ||
    (us && order.funnel !== "us_main")
  ) {
    throw new SupportError(
      "No matching fulfilled live app purchase. Check ownership internally. Do not ask for birth details.",
      409,
    );
  }
  const { features } = purchaseBenefits(order);
  if (
    !features.some(
      (key) =>
        birthReports.includes(key) && user.unlocked_features?.[key] === true,
    )
  )
    throw new SupportError(
      "No purchased and unlocked personal report on this order.",
      409,
    );
  const raw = us ? order.birth_details : order.birth_details_snapshot;
  const birth = normalizeBirthDetailsSnapshot(raw, "support_checkout");
  const revision = digest(JSON.stringify({ market, user, profile, order }));
  const complete = !!(
    birth?.completeForBirthChart &&
    ((birth.hasBirthTime && birth.birthMinute !== null) ||
      (us && !birth.knowsBirthTime))
  );
  return {
    id,
    market,
    user,
    profile,
    order,
    raw,
    birth,
    revision,
    complete,
    features,
  };
}

export async function inspectRecipient(id: string, paymentId: string) {
  const { market, user, profile, birth, revision, complete, features } =
    await evidence(id, paymentId);
  return {
    market,
    paymentId,
    revision,
    features,
    complete,
    user,
    profile,
    checkout: birth && {
      date: getBirthDateIso(birth),
      time: getBirthTime24(birth),
      place: birth.birthPlace,
      knowsBirthTime: birth.knowsBirthTime,
      gender: birth.gender,
      relationshipStatus: birth.relationshipStatus,
    },
    instruction:
      "Use a verified order and existing recipient evidence only. Never request birth or personal details. Leave ambiguous cases open for internal review.",
  };
}

export function recipientInput(input: Record<string, unknown>) {
  const paymentId = identifier(input.paymentId);
  const revision = requireText(input.revision, "checkout revision", 64);
  const messageId = requireText(input.messageId, "Gmail message ID", 32);
  if (
    !/^[a-f0-9]{64}$/.test(revision) ||
    !/^[a-f0-9]{12,32}$/i.test(messageId) ||
    input.verifiedRecipient !== true
  )
    throw new SupportError(
      "Inspect the order and verify the intended recipient against the existing thread first.",
    );
  const name =
    input.name == null ? null : requireText(input.name, "recipient name", 100);
  if (name && !/^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u.test(name))
    throw new SupportError(
      "Use only the recipient name already provided in the customer message.",
    );
  if (
    Object.keys(input).some(
      (k) =>
        ![
          "paymentId",
          "revision",
          "messageId",
          "verifiedRecipient",
          "name",
        ].includes(k),
    )
  )
    throw new SupportError(
      "Only checkout-derived birth, gender and relationship fields are supported.",
    );
  return { paymentId, revision, messageId, name, verifiedRecipient: true };
}

export async function applyRecipient(
  actionId: string,
  id: string,
  payload: Record<string, unknown>,
) {
  const input = recipientInput(payload);
  const { market, user, profile, birth, revision, complete, raw } =
    await evidence(id, input.paymentId);
  if (revision !== input.revision)
    throw new SupportError("Records changed. Inspect the order again.", 409);
  if (!complete || !birth || !birth.gender)
    throw new SupportError(
      "Incomplete checkout snapshot. Check existing evidence internally and do not ask the customer for details.",
      409,
    );
  const western = market === "US" ? await calculateWesternChart(birth) : null;
  const vedic = western ? null : await calculateBirth({ ...birth });
  const signs = western
    ? {
        sun: western.data.sun_sign,
        moon: western.data.moon_sign,
        ascendant: western.data.ascendant,
      }
    : vedic!.signs;
  const birthChanged = [profile, user].some((row) => {
    if (!row) return true;
    const old = birthInput(row);
    return (
      getBirthDateIso(old) !== getBirthDateIso(birth) ||
      getBirthTime24(old) !== getBirthTime24(birth) ||
      old.birthPlace !== birth.birthPlace ||
      (row === profile && old.knowsBirthTime !== birth.knowsBirthTime)
    );
  });
  const { data, error } = await db().rpc("support_correct_recipient", {
    p_action: actionId,
    p_birth_changed: birthChanged,
    p_market: market,
    p_order_birth: raw,
    p_user_at: user.updated_at,
    p_profile_at: profile?.updated_at ?? null,
    p_signs: signs,
    p_natal: vedic
      ? {
          chart: vedic.result.chart,
          dasha: vedic.result.dasha,
          birth_data: birth,
        }
      : null,
  });
  if (error)
    throw new SupportError(
      "Recipient correction could not be committed. Recheck the order, account and case before retrying.",
      409,
    );
  return data;
}
