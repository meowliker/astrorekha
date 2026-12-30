export const SUPERPROFILE_RETURN_URL = "https://astrorekha.com/payment/processing?gateway=superprofile";
export const RETURN_ORDER_KEY = "astrorekha_superprofile_return_order";

export const isSuperProfileOrderId = (id: string) => /^ARSP[a-f0-9]{32}$/.test(id);

// Last-resort pointer if the browser discards both storage entries on a
// payment app switch. The separate HttpOnly owner cookie is still required.
const POINTER = "ar_sp_return";
function setReturnPointer(value: string, seconds: number) {
  try {
    document.cookie = `${POINTER}=${value}; Max-Age=${seconds}; Path=/payment/processing; SameSite=Lax; Secure`;
  } catch { /* A browser can disable cookies. */ }
}

export function readReturnPointer() {
  try {
    const id = document.cookie.split(/;\s*/).find(pair => pair.startsWith(POINTER + "="))?.slice(POINTER.length + 1) || "";
    return isSuperProfileOrderId(id) ? id : "";
  } catch { return ""; }
}

export function rememberSuperProfileOrder(orderId: string) {
  if (!isSuperProfileOrderId(orderId)) return;
  setReturnPointer(orderId, 7200);
  try {
    sessionStorage.setItem(RETURN_ORDER_KEY, orderId);
  } catch { /* Existing pending checkout storage can also recover this order. */ }
}

export function readSuperProfileReturnOrder() {
  try {
    const orderId = sessionStorage.getItem(RETURN_ORDER_KEY) || "";
    return isSuperProfileOrderId(orderId) ? orderId : "";
  } catch {
    return "";
  }
}

export function clearSuperProfileReturnOrder(orderId: string) {
  if (readReturnPointer() === orderId) setReturnPointer("", 0);
  try {
    if (readSuperProfileReturnOrder() === orderId) sessionStorage.removeItem(RETURN_ORDER_KEY);
  } catch { /* A storage failure cannot change verified payment status. */ }
}
