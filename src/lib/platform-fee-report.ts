import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProfitFinancialBounds } from './profit-financial-bounds';
import { readAdSourceFinance, type FinanceScope } from './admin-source-finance';
import type { AcquisitionFunnel, AdSource } from './admin-acquisition';
import { superProfileSettlementFee } from './superprofile-settled-fees';
import { pineLabsSettlementFee } from './pinelabs-settled-fees';
import { summarizePlatformFees, type PlatformFeeEvidence, type PlatformFeePurchase, type PlatformFeeSummary } from './platform-fees';

export type PlatformFeeDay = PlatformFeeSummary & { feeReceipts: number };
export function unavailablePlatformFeeDays(dates: string[], note: string) {
  return new Map(dates.map(date=>[date, {platformFee:null,platformFeeGst:null,knownPlatformFee:0,fastrrCommission:0,gatewayFee:null,missingFeePayments:0,feeReceipts:-1,platformFeeNote:note} as PlatformFeeDay]));
}
export async function readPlatformFeeDays(db: () => SupabaseClient, dates: string[], funnel: AcquisitionFunnel, source: AdSource, mode: string, scope?: FinanceScope) {
  const result = new Map<string, PlatformFeeDay>();
  if (!dates.length) return result;
  const unavailable = (note: string) => unavailablePlatformFeeDays(dates, note);
  // Stripe/other providers need actual settlement fees, not the India Fastrr rate.
  if (funnel.startsWith('us-')) return unavailable('Platform fees for this gateway have not been reconciled yet.');
  const evidence = new Map(dates.map(date => [date, [] as PlatformFeeEvidence[]]));
  const purchases = new Map(dates.map(date=>[date, [] as PlatformFeePurchase[]]));
  try {
    const sorted=[...dates].sort();
    const days=await readAdSourceFinance(db(),funnel,source,sorted[0],sorted.at(-1)!,mode,scope,(row,date,at,amount)=>{
      if (amount===0) return;
      const gateway=String(row.gateway || 'payu');
      const fee = pineLabsSettlementFee(funnel, row, amount) ?? superProfileSettlementFee(funnel, row, amount);
      if (fee) evidence.get(date)?.push(fee);
      purchases.get(date)?.push({id:String(row.id),paymentKey:`${gateway}:${row.gateway_transaction_id || row.gateway_order_id || row.payu_txn_id || row.id}`,
        gateway,amountMinor:amount,currency:'INR',occurredAt:at});
    },true);
    for (const date of dates) {
      const fees = evidence.get(date)!;
      const summary = summarizePlatformFees(purchases.get(date)!, fees);
      if (fees.some(fee => fee.paymentKey.startsWith('superprofile:'))) {
        summary.platformFeeNote = [summary.platformFeeNote, 'Matched Cosmofeed fees include GST.'].filter(Boolean).join(' ');
      }
      if (fees.some(fee => fee.paymentKey.startsWith('pinelabs:'))) {
        summary.platformFeeNote = [summary.platformFeeNote, 'Matched Pine Labs fees use the total deduction and GST fields from the payout records.'].filter(Boolean).join(' ');
      }
      result.set(date, {...summary, feeReceipts: days.find(day => day.date === date)?.received ?? -1});
    }
    return result;
  } catch {
    return unavailable('Platform fee evidence could not be read completely. No zero fee has been assumed.');
  }
}

type Row={date:string;revenue:number|null;grossRevenue?:number;received?:number;netRevenue?:number|null;profit?:number|null;financialBounds?:ProfitFinancialBounds};
/** Overlay on the unadjusted cached response; never save fee-adjusted profit snapshots. */
export function applyPlatformFeeDay<T extends Row>(row:T,day:PlatformFeeDay,majorUnits:boolean) {
  const divisor=majorUnits?100:1;
  const expected=Math.round(Number(majorUnits?row.grossRevenue:row.received)*divisor);
  const covered=Number.isSafeInteger(expected)&&expected===day.feeReceipts;
  const platformFee=covered?day.platformFee:null;
  const profitBeforePlatformFee=majorUnits?row.netRevenue:row.profit;
  const profit=platformFee===null||profitBeforePlatformFee==null?null:Math.round((profitBeforePlatformFee-platformFee/divisor)*100)/100;
  return {...row,...day,platformFee:platformFee===null?null:platformFee/divisor,
    estimatedFeePayments:covered?day.estimatedFeePayments:undefined,
    platformFeeGst:covered && day.platformFeeGst != null ? day.platformFeeGst/divisor : null,
    knownPlatformFee:day.knownPlatformFee/divisor,
    platformFeeNote:covered?day.platformFeeNote:[day.platformFeeNote,'Fee coverage does not reconcile to the receipts in this row.'].filter(Boolean).join(' '),
    ...(majorUnits?{netRevenue:profit,profitPercent:profit===null?null:row.revenue?profit/row.revenue*100:0,financialBounds:row.financialBounds ? {...row.financialBounds,netRevenue:platformFee===null || !row.financialBounds.netRevenue?undefined:{min:row.financialBounds.netRevenue.min-platformFee/divisor,max:row.financialBounds.netRevenue.max-platformFee/divisor}}:undefined}:{profit})};
}
