// Paste into Code by Zapier after mapping `notification` to SuperProfile Step Output.
// Outputs a PII-minimized JSON STRING for a later authenticated POST action.
// No fetch, secrets, fulfillment, emails or tracking. Also importable for local tests.
function normalizeSuperProfileRelay(raw) {
  if (typeof raw !== 'string' || raw.length > 65536) throw new Error('Missing or oversized notification');
  raw = raw.trim();
  if (raw.startsWith('Object.to_json(') && raw.endsWith(')')) raw = raw.slice(15, -1);
  const event = JSON.parse(raw);
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error('Invalid notification');
  if (event.status !== 'Payment Completed' || event.productType !== 'Payment Page') throw new Error('Unsupported notification');
  const refs = ['astrorekha order reference', 'astrorekha test reference']
    .filter(key => Object.hasOwn(event, key)).map(key => event[key]);
  if (refs.some(ref => typeof ref !== 'string' || !ref) || new Set(refs).size > 1) throw new Error('Ambiguous checkout reference');
  const page = new URL(event.queryParams?.referrer);
  const utmRefs = [event.queryParams?.utm_content, event.querystring?.utm_content, ...page.searchParams.getAll('utm_content')]
    .filter(value => value !== undefined && value !== null);
  // Never derive buyer details from a URL or pass arbitrary URL data.
  const automatic = utmRefs.some(value => typeof value === 'string' && value.startsWith('arsp_'));
  if (automatic && (utmRefs.some(value => typeof value !== 'string' || !/^arsp_[A-Za-z0-9_-]{43}$/.test(value))
    || new Set(utmRefs).size !== 1 || refs.some(ref => ref !== utmRefs[0]))) throw new Error('Ambiguous automatic checkout reference');
  // The provider's Primary fields can belong to a previously signed-in
  // profile. For these guest payment pages, the submitted form fields win.
  const form = name => Object.entries(event).find(([key]) => key.trim().toLowerCase() === name)?.[1];
  const email = form('email');
  const phone = form('phone');
  const whatsapp = form('astrorekha whatsapp updates') === 'Yes, send me AstroRekha order updates on WhatsApp';
  const bundlePages = ['6b17dbc409e2bb0007857e10','6b17dbaa09e2bb000785787e','6b17db15b12f1e000903ce27'];
  const buyer = page.origin === 'https://superprofile.bio' && bundlePages.some(id => page.pathname === '/vp/' + id)
    && typeof email === 'string' && ['string','number'].includes(typeof phone)
    ? { email: email.trim(), phone: String(phone).trim(), whatsapp, source: "checkout_form" } : undefined;
  if (automatic) { page.search = ''; page.hash = ''; }
  // Even an unlinked receipt must never forward checkout contact parameters.
  if (!automatic && (page.searchParams.has('email') || page.searchParams.has('phone'))) {
    page.searchParams.delete('email');
    page.searchParams.delete('phone');
    for (const [key, expected] of [['utm_source', 'astrorekha'], ['utm_medium', 'checkout'], ['utm_campaign', 'main_bundle']]) {
      if (page.searchParams.getAll(key).length === 1 && page.searchParams.get(key) === expected) page.searchParams.delete(key);
    }
  }
  if (!Array.isArray(event.selectedProducts) || event.selectedProducts.some(item => !item || typeof item.title !== 'string')) {
    throw new Error('Invalid product evidence');
  }
  if (!['string', 'number'].includes(typeof event.amount)) throw new Error('Invalid amount');
  return { payload_json: JSON.stringify({
    buyer, version: automatic ? 3 : 2, status: event.status, payment_id: event.payment_Id, amount_rupees: String(event.amount),
    provider_date: event.date ?? null, page_url_hint: page.toString(),
    product_title: event.productTitle, selected_product_titles: event.selectedProducts.map(item => item.title),
    checkout_reference: automatic ? utmRefs[0] : refs[0] ?? null,
  }) };
}
if (typeof module !== 'undefined') module.exports = { normalizeSuperProfileRelay };
// In the Zapier editor append: return normalizeSuperProfileRelay(inputData.notification);
