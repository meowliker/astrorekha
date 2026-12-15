import { Gift, Globe2, Heart, Hash, MapPin, Sparkles, Star } from "lucide-react";
import { ASTRO_MAP_DISCOUNT_PERCENT, ASTRO_MAP_ORIGINAL_PRICE, ASTRO_MAP_PRICE, ASTRO_MAP_PROMO_CODE, money } from "@/lib/astro-map/catalog";
import styles from "./checkout-summary.module.css";

export function CheckoutSummary() {
  return (
    <div className={styles.summary}>
      <ul className={styles.benefits}>
        <li><span className={styles.icon}><Globe2 /></span><span><strong>Personalized astrocartography analysis</strong> in your PDF report</span></li>
        <li><span className={styles.icon}><Sparkles /></span><strong>Discover what your planetary lines mean</strong></li>
        <li><span className={styles.icon}><MapPin /></span><span><strong>Location insights</strong> for your goals</span></li>
      </ul>
      <div className={styles.promo}>
        <Gift aria-hidden="true" />
        <div><strong>Promo Code {ASTRO_MAP_PROMO_CODE} Applied</strong><span>You save {ASTRO_MAP_DISCOUNT_PERCENT}%</span></div>
        <span className={styles.discount}>-{ASTRO_MAP_DISCOUNT_PERCENT}%</span>
      </div>
      <p className={styles.paymentNote}>{money(ASTRO_MAP_PRICE)} for your complete report bundle. One-time payment. No subscription.</p>
      <hr className={styles.divider} />
      <h3 className={styles.heading}>YOUR SUMMARY</h3>
      <ul className={styles.items}>
        <li><Globe2 /><span>Astrocartography Report</span><span className={styles.price}><s>{money(ASTRO_MAP_ORIGINAL_PRICE)}</s><strong>{money(ASTRO_MAP_PRICE)}</strong></span></li>
        {[{ Icon: Star, name: "Natal Chart Report" }, { Icon: Heart, name: "Your Love Report" }, { Icon: Hash, name: "Numerology Report" }].map(({ Icon, name }) => (
          <li key={name}><Icon /><span>{name}</span><strong className={styles.included}>Included</strong></li>
        ))}
      </ul>
      <div className={styles.savings}><span>Total savings</span><strong>-{money(ASTRO_MAP_ORIGINAL_PRICE - ASTRO_MAP_PRICE)}</strong></div>
      <div className={styles.total}><div><strong>Your personalized map</strong><span>Due today (USD):</span></div><strong>{money(ASTRO_MAP_PRICE)}</strong></div>
    </div>
  );
}
