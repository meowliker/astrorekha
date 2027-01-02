import { createHash, timingSafeEqual } from "node:crypto";
import type { ReceiptConfig } from "./superprofile-receipts";

// One owner-authorized purchase. This page never participates in the public catalog.
export const privateSuperProfileCheck = {
  orderId: "ARSPd0251ce61f7a08829f896292e09f52bb",
  pageId: "6b38d9a9f971f00008392e62",
  title: "AstroRekha · Private Palm Reading QA",
  itemTitle: "Palm Reading",
  email: "team.astrorekha+qa-recovery-e09f52bb@gmail.com",
  amount: 100,
} as const;

const launchProof = Buffer.from("4474014190e0c66b73ea65a69e4c09769ee615c048dd811f5451668277bd4b15", "hex");

export function authorizedPrivateSuperProfileCheck(header: string | null) {
  if (!header || !/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  return timingSafeEqual(createHash("sha256").update(header.slice(7)).digest(), launchProof);
}

export function privateSuperProfileReceiptConfig(config: ReceiptConfig, order: {
  id: string; amount: number; type: string; bundle_id: string; customer_email: string | null;
}): ReceiptConfig {
  if (order.id !== privateSuperProfileCheck.orderId || order.amount !== privateSuperProfileCheck.amount
    || order.type !== "bundle" || order.bundle_id !== "palm-reading"
    || order.customer_email !== privateSuperProfileCheck.email || config.mode !== "live") return config;
  return { ...config, pageIds: [...config.pageIds, privateSuperProfileCheck.pageId] };
}
