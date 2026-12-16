import assert from "node:assert/strict";
import { calculateProfitSheetGst, indianAdGstApplies } from "../src/lib/profit-sheet-gst";

const octoberExample = calculateProfitSheetGst(148559.28, 0.18, 51119.63 + 29261.27);
assert.deepEqual(octoberExample, {
  revenueGst: 26740.67,
  adGstCredit: 14468.56,
  gst: 12272.11,
});
assert.deepEqual(calculateProfitSheetGst(1000, 0.05, 0), {
  revenueGst: 50,
  adGstCredit: 0,
  gst: 50,
});
assert.deepEqual(calculateProfitSheetGst(0, 0.18, 100), {
  revenueGst: 0,
  adGstCredit: 18,
  gst: -18,
});
assert.equal(indianAdGstApplies("2026-09-30"), false);
assert.equal(indianAdGstApplies("2026-10-01"), true);

console.log("Profit Sheet GST calculations passed.");

import {indiaRevenueGstPaise, orderSalesGstPaise} from '../src/lib/profit-sheet-gst';
const sunday='2026-12-13';
assert.equal(orderSalesGstPaise({amount:188682,gst_amount:28782},188682,sunday),28782);
assert.equal(orderSalesGstPaise({tax_mode:'inclusive'},11800,sunday),1800);
assert.equal(orderSalesGstPaise({amount:11800,gst_amount:0},11800,sunday),0);
assert.equal(orderSalesGstPaise({},10000,sunday),1800);
assert.throws(()=>orderSalesGstPaise({amount:100,gst_amount:150},100,sunday));
assert.deepEqual(calculateProfitSheetGst(60777.08,.18,100),{revenueGst:10939.87,adGstCredit:18,gst:10921.87});
assert.equal(indiaRevenueGstPaise(3084912),555284);
assert.equal(indiaRevenueGstPaise(11800),2124);
assert.equal(indiaRevenueGstPaise(-25),-5);
assert.equal(indiaRevenueGstPaise(25),5);
assert.throws(()=>indiaRevenueGstPaise(NaN));
