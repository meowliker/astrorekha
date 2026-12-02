import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { buildCombinedOrderInvoice, type OrderInvoice } from '@/lib/order-invoice';
import type { AccessEmail } from './email';

/** Reuse the existing INR invoice. US receipts use captured USD totals, including discounts. */
export async function purchaseInvoice(row: AccessEmail): Promise<OrderInvoice> {
  if (row.invoice_snapshot) return row.invoice_snapshot;
  if (row.source === 'IN') {
    const invoice = await buildCombinedOrderInvoice(row.order_ids?.length ? row.order_ids : [row.order_id]);
    if (invoice.customer.userId !== row.user_id || invoice.customer.email.toLowerCase() !== row.email || Math.round(invoice.total * 100) !== Number(row.amount_minor)) throw new Error('Invoice identity/amount mismatch');
    return invoice;
  }
  const ids = row.order_ids?.length ? row.order_ids : [row.order_id];
  const orders = await Promise.all(ids.map(async id => {
    const {data:order,error} = await getSupabaseAdmin().from('us_main_orders').select('*').eq('id',id).eq('user_id',row.user_id).maybeSingle();
    if (error || !order || order.payment_status !== 'paid' || !order.fulfilled_at ||
        order.customer_email?.toLowerCase() !== row.email || order.currency !== 'USD') throw new Error('Verified invoice unavailable');
    return order;
  }));
  const order = orders[0];
  if (order.id !== row.order_id || new Set(ids).size !== ids.length ||
      orders.slice(1).some(child => order.type !== 'bundle' || child.type !== 'upsell' || child.parent_order_id !== order.id)) {
    throw new Error('Invoice checkout group mismatch');
  }
  const amount = orders.reduce((sum, paid) => sum + Number(paid.paid_amount_cents ?? paid.amount_cents), 0);
  if (amount !== Number(row.amount_minor)) throw new Error('Invoice amount mismatch');
  const items = orders.flatMap(paid => {
    const captured = Number(paid.paid_amount_cents ?? paid.amount_cents), subtotal = Number(paid.amount_cents);
    let before = 0;
    return (paid.line_items as {name:string;cents:number}[]).map(item => {
      const prior = Math.round(before * captured / subtotal); before += item.cents;
      return {name:item.name,quantity:1,amount:(Math.round(before * captured / subtotal)-prior)/100,txnId:paid.id,paymentId:paid.stripe_payment_id};
    });
  });
  if (!items.length || Math.round(items.reduce((sum,item)=>sum+item.amount,0)*100)!==amount) throw new Error('Invoice lines do not match payment');
  return {invoiceNumber:`AR-US-${order.id}`,invoiceDate:order.paid_at||order.fulfilled_at,customer:{userId:row.user_id,email:row.email},payment:{status:'paid',type:order.type,gateway:'Stripe',txnId:order.id,paymentId:order.stripe_payment_id||'',paidAt:order.paid_at||order.fulfilled_at},items,subtotal:amount/100,taxLines:[],total:amount/100,currency:'USD',deliveryStatus:'Completed digitally in-app'};
}

/** The browser confirmation and background worker share one delivery ledger. */
export async function queueInvoiceConfirmation(invoice: OrderInvoice): Promise<boolean> {
  const db=getSupabaseAdmin();
  const {data:config,error}=await db.from('purchase_access_config').select('enabled,starts_at').eq('id',true).maybeSingle();
  if(error){
    if(['42P01','PGRST205'].includes(error.code))return false; // Code-before-migration compatibility.
    throw new Error('Confirmation queue unavailable');
  }
  if(!config?.enabled || invoice.currency!=='INR' || invoice.total<=0 || Date.parse(invoice.payment.paidAt)<Date.parse(config.starts_at))return false;
  const queued = ['bundle','bundle_payment'].includes(invoice.payment.type)
    ? await db.rpc('complete_purchase_receipt', {p_source:'IN',p_order_id:invoice.payment.txnId,
        p_user_id:invoice.customer.userId,p_email:invoice.customer.email})
    : await db.rpc('enqueue_purchase_access_emails');
  if(queued.error || (['bundle','bundle_payment'].includes(invoice.payment.type) && !queued.data))throw new Error('Unable to queue invoice confirmation');
  return true;
}
