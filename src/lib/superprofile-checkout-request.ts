/** Bound the browser wait without changing or recreating the saved order. A
 * timed-out server request may still finish, so recovery must use the same ID. */
export async function superProfileCheckoutRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, { ...init, cache: "no-store", signal: controller.signal });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Unable to load checkout. Please retry.");
    return result as T;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("Checkout is taking longer than expected. Retry using this page, or check payment status if you have already paid.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
