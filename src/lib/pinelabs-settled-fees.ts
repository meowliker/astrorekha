import { createHash } from 'node:crypto';
import type { AcquisitionFunnel, Attribution } from './admin-acquisition';
import type { PlatformFeeEvidence } from './platform-fees';
import settled from './pinelabs-mpr-ledger.json';

// Server-only extracts from Pine Labs consolidated MPR, "Trxn details".
// Each entry points to a SALE row by payout date and worksheet row number.
// Match columns N, O, L and AN. BL is the total fee including taxes, verified
// against the difference between gross and paid to merchant (BV).
// Keep customer details, raw payment identifiers and bank details out of git.
type Settlement = { report: string; row: number; feePaise: number };
const ledger: Readonly<Record<string, Settlement>> = settled;

export function pineLabsSettlementFee(
  funnel: AcquisitionFunnel, payment: Attribution, amountMinor: number,
): PlatformFeeEvidence | undefined {
  const { gateway, id, gateway_order_id: order, gateway_transaction_id: transaction } = payment;
  if (gateway !== 'pinelabs' || !id || !order || !transaction) return;
  const key = createHash('sha256')
    .update(JSON.stringify([funnel, gateway, id, order, transaction, amountMinor]))
    .digest('hex');
  const match = ledger[key];
  if (!match) return;
  return {
    paymentKey: 'pinelabs:' + transaction,
    component: 'gateway',
    amountMinor: match.feePaise,
    evidenceId: 'pinelabs-mpr:' + match.report + ':' + match.row,
  };
}
