import { notFound } from "next/navigation";
import { validOrderId } from "@/lib/astro-map/catalog";
import { AstroMapOrders } from "../orders-panel";
import { AstroMapOrderDetail } from "../order-details";
import MapTracking from "../tracking/dashboard";
import AstroMapAdmin from "../workspace";
export default async function Page({ params }: { params: Promise<{ view?: string[] }> }) {
  const { view } = await params;
  const tab = view?.[0] || "orders";
  if (tab === "orders" && view?.length === 2 && validOrderId(view[1]))
    return <AstroMapOrderDetail key={view[1]} id={view[1]} />;
  if (
    (view?.length || 0) > 1 ||
    !["revenue", "orders", "reports", "tracking", "meta-details", "analytics", "profit"].includes(tab)
  )
    notFound();
  if (tab === "orders" || tab === "reports") return <AstroMapOrders key={tab} reports={tab === "reports"} />;
  if (tab === "tracking") return <MapTracking />;
  return <AstroMapAdmin tab={tab} />;
}
