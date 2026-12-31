import { createHash } from 'node:crypto';
import type { AcquisitionFunnel, Attribution } from './admin-acquisition';
import type { PlatformFeeEvidence } from './platform-fees';
import settled from './pinelabs-mpr-ledger.json';

// Server-only extracts from Pine Labs settlements. Each entry points to the
// payout date and a row in the MPR worksheet or the settlement API response.
// Fees are reconciled against gross less the amount paid for the same sale.
// Keep customer details, raw payment identifiers and bank details out of git.
type Settlement = { report: string; row: number; feePaise: number; gstPaise?: number; source?: string };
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
    amountMinor: match.feePaise, gstMinor: match.gstPaise,
    evidenceId: (match.source === 'settlement-api' ? 'pinelabs-settlement-api:' : 'pinelabs-mpr:') + match.report + ':' + match.row,
  };
}
