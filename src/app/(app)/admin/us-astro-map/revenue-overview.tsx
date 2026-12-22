"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Download } from "lucide-react";
import styles from "@/components/admin/revenue/revenue.module.css";
import { ASTRO_MAP_PLANS, mapPlanName, money } from "@/lib/astro-map/catalog";
import { ASTRO_MAP_REPORT_ATTACHMENTS } from "@/lib/astro-map/report-delivery-template";
import type { Dashboard } from "./workspace";

/** Uses the main Revenue Dashboard's visual system, with Astro Map data only. */
export function MapRevenueOverview({ data }: { data: Dashboard }) {
  const [section, setSection] = useState("Overview");
  const net = data.gross - data.refunds;
  const daily = [...data.daily].sort((a, b) => a.day.localeCompare(b.day));
  const peak = Math.max(100, ...daily.map(d => d.gross - d.refunds));
  const x = (i: number) => 50 + (i / Math.max(1, daily.length - 1)) * 590;
  const y = (n: number) => 180 - (n / peak) * 145;
  const points = daily.map((d, i) => `${x(i)},${y(d.gross - d.refunds)}`).join(" ");
  function exportDaily() {
    const csv = ["Date,Orders,Gross USD,Refunds USD,Net sales USD", ...daily.map(d => `${d.day},${d.orders},${(d.gross / 100).toFixed(2)},${(d.refunds / 100).toFixed(2)},${((d.gross - d.refunds) / 100).toFixed(2)}`)].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "astro-map-revenue.csv"; a.click(); URL.revokeObjectURL(url);
  }
  return <div className={styles.dashboard} style={{ minHeight: "auto" }}>
    <div className={styles.main}>
      <div className={styles.dashboardTools}><div><h2>Astro Map revenue</h2><p>Verified live payments · USD · IST calendar days</p></div><button onClick={exportDaily}><Download size={14} />Export daily sales</button></div>
      <nav className={styles.tabs} aria-label="Revenue sections">{["Overview", "Reports"].map(t => <button key={t} className={section === t ? styles.activeTab : ""} onClick={() => setSection(t)} aria-current={section === t ? "page" : undefined}>{t}</button>)}</nav>
      <div className={styles.metrics}>
        {[["Net sales", money(net), "Gross payments less refunds"], ["Paid orders", String(data.paidOrders), "Each order counted once"], ["Refunds", money(data.refunds), "Applied to original sale date"], ["Average order", data.paidOrders ? money(Math.round(data.gross / data.paidOrders)) : "—", "Gross sales ÷ paid orders"], ["Generated PDFs", String(data.generated), "Across all report types"]].map(([label, value, detail], i) => <div className={`${styles.metric} ${i === 0 ? styles.accentMetric : ""}`} key={label}><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>)}
      </div>
      {section === "Overview" ? <>
        <div className={styles.overviewGrid}>
          <section className={styles.section}><div className={styles.sectionHead}><div><h2>Sales over time</h2><p>Net sales by payment date</p></div></div><div className={styles.chartReadout}><strong>{money(net)}</strong><span>selected period</span></div>
            <div className={styles.chart}><svg viewBox="0 0 680 220" role="img" aria-label={`Net sales by day, ${money(net)} total`}>
              {[0, .5, 1].map(n => <g key={n}><line x1="50" x2="650" y1={y(peak * n)} y2={y(peak * n)} stroke="#293137" /><text x="0" y={y(peak * n) + 4} fill="currentColor" fontSize="10">${(peak * n / 100).toFixed(0)}</text></g>)}
              {daily.length > 1 && <polyline points={points} fill="none" stroke="#88d4b4" strokeWidth="2.5" />}
              {daily.map((d, i) => <circle key={d.day} cx={x(i)} cy={y(d.gross - d.refunds)} r="3.5" fill="#88d4b4"><title>{d.day}: {money(d.gross - d.refunds)} · {d.orders} orders</title></circle>)}
              {daily.length > 0 && <><text x="50" y="210" fill="currentColor" fontSize="10">{daily[0].day}</text><text x="640" y="210" fill="currentColor" fontSize="10" textAnchor="end">{daily.at(-1)!.day}</text></>}
            </svg></div>
          </section>
          <section className={styles.section}>
            <div className={styles.sectionHead}><div><h2>Revenue by package</h2><p>Each payment counts once. Amounts in USD.</p></div></div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr>{["Package", "Orders", "Gross", "Refunds", "Net sales"].map(h => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                  {[...ASTRO_MAP_PLANS.map(p => p.id), null].map(id => {
                    const row = data.plans.find(p => p.plan_id === id);
                    if (id === null && !row) return null;
                    const { orders = 0, gross = 0, refunds = 0 } = row ?? {};
                    return <tr key={id ?? "legacy"}>
                      <td>{mapPlanName(id)}</td><td>{orders}</td><td>{money(gross)}</td>
                      <td>{money(refunds)}</td><td>{money(gross - refunds)}</td>
                    </tr>;
                  })}
                  <tr><td><strong>Total</strong></td><td>{data.paidOrders}</td><td>{money(data.gross)}</td><td>{money(data.refunds)}</td><td>{money(net)}</td></tr>
                </tbody>
              </table>
            </div>
            <Link href="/admin/us-astro-map/profit" className="mt-5 inline-flex items-center gap-1 text-xs text-emerald-200">Open Profit Sheet <ArrowUpRight size={13} /></Link>
          </section>
        </div>
        <div className={styles.twoColumns}><section className={styles.section}><div className={styles.sectionHead}><div><h2>Fulfillment</h2><p>Report progress for payments in the selected period</p></div></div><div className={styles.summaryRows}>{[["Paid orders", data.paidOrders], ["Orders ready", data.bundlesReady], ["Orders delivered", data.delivered]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div></section><section className={styles.section}><div className={styles.sectionHead}><div><h2>Acquisition</h2><p>Recorded Astro Map visitor cohort</p></div></div><div className={styles.summaryRows}>{[["Visitors", data.visits], ["Email captures", data.stages.email_saved || 0], ["Purchases in visitor cohort", data.cohortPurchases]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div></section></div>
      </> : <section className={styles.section}><div className={styles.sectionHead}><div><h2>Reports included in paid orders</h2><p>Included PDFs do not create extra orders or revenue.</p></div><Link href="/admin/us-astro-map/reports" className="inline-flex items-center gap-1 text-emerald-200">Generated reports <ArrowUpRight size={14} /></Link></div><div className={styles.tableWrap}><table className={styles.table}><thead><tr>{["Report", "Paid orders", "Generated PDFs", "Separate charge"].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{ASTRO_MAP_REPORT_ATTACHMENTS.map(a => <tr key={a.kind}><td>{a.title}</td><td>{data.products.find(p => p.kind === a.kind)?.purchased || 0}</td><td>{data.products.find(p => p.kind === a.kind)?.generated || 0}</td><td>$0.00</td></tr>)}</tbody></table></div></section>}
      <details className={styles.daily}><summary>Daily sales details</summary><div className={styles.tableWrap}><table className={styles.table}><thead><tr>{["Date · IST", "Orders", "Gross sales", "Refunds", "Net sales"].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{daily.map(d => <tr key={d.day}><td>{d.day}</td><td>{d.orders}</td><td>{money(d.gross)}</td><td>{money(d.refunds)}</td><td>{money(d.gross - d.refunds)}</td></tr>)}</tbody></table></div></details>
    </div>
  </div>;
}
