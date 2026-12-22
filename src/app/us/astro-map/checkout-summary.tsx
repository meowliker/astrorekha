import {
  ASTRO_MAP_DISCOUNT_PERCENT,
  ASTRO_MAP_PLANS,
  money,
  type MapPlan,
} from "@/lib/astro-map/catalog";
import styles from "./checkout-summary.module.css";

const descriptions = {
  map: "Your personalized Astrocartography Report",
  love: "Your Astro Map and Love Report",
  complete: "Astro Map, Love, Natal Chart and Numerology reports",
};

export function CheckoutSummary({
  plan,
  onSelect,
  disabled,
}: {
  plan: MapPlan;
  onSelect: (plan: MapPlan) => void;
  disabled: boolean;
}) {
  return (
    <div className={styles.summary}>
      <div className={styles.heading}>
        <h3 id="package-title">Choose your package</h3>
        <span>{ASTRO_MAP_DISCOUNT_PERCENT}% off</span>
      </div>
      <fieldset aria-labelledby="package-title" disabled={disabled}>
        {ASTRO_MAP_PLANS.map((option) => (
          <label key={option.id} className={styles.option}>
            <input
              type="radio"
              name="astro-map-package"
              value={option.id}
              checked={plan.id === option.id}
              onChange={() => onSelect(option)}
            />
            <span>
              <strong>{option.name}</strong>
              <small>{descriptions[option.id]}</small>
            </span>
            <span className={styles.prices}>
              <s><span className="sr-only">Original price </span>${option.originalPrice / 100}</s>
              <b><span className="sr-only">Current price </span>${option.price / 100}</b>
            </span>
          </label>
        ))}
      </fieldset>
      <div className={styles.total} aria-live="polite" aria-atomic="true">
        <span>
          <strong>Due today</strong>
          <small>One-time payment · USD</small>
        </span>
        <b>{money(plan.price)}</b>
      </div>
    </div>
  );
}
