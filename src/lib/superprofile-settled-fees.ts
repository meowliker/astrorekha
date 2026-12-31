import { createHash } from 'node:crypto';
import type { AcquisitionFunnel, Attribution } from './admin-acquisition';
import type { PlatformFeeEvidence } from './platform-fees';

// Only reviewed AstroRekha settlement rows, keyed by a hash of the exact sale.
// Never store contact details or provider IDs in this ledger.
type Ledger = Readonly<Record<string, { feePaise: number; gstPaise?: number; reference: string }>>;
const settlements: Ledger = {};

export function superProfileSettlementFee(
  funnel: AcquisitionFunnel, payment: Attribution, amountMinor: number, ledger = settlements,
): PlatformFeeEvidence | undefined {
  const { gateway, id, gateway_order_id: order, gateway_transaction_id: transaction } = payment;
  if (gateway !== 'superprofile' || funnel !== 'astrorekha' || !id || !order || order !== transaction) return;
  const key = createHash('sha256')
    .update(JSON.stringify([funnel, gateway, id, order, transaction, amountMinor]))
    .digest('hex');
  const match = ledger[key];
  if (!match) return;
  if (!match.reference || !Number.isSafeInteger(match.feePaise) || match.feePaise < 0 || match.feePaise > amountMinor)
    throw new Error('Invalid Cosmofeed settlement');
  return { paymentKey: 'superprofile:' + transaction, component: 'gateway',
    amountMinor: match.feePaise, gstMinor: match.gstPaise, evidenceId: match.reference };
}
