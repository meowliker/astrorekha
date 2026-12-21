/** Pure, server-side bundle rendering. No database writes, email or network access. */
import crypto from 'node:crypto';
import {renderReportDraft} from './report-pdf-draft';
import {renderNatalReportDraft} from './natal-report-pdf-draft';
import {renderLoveReportDraft} from './love-report-pdf-draft';
import {renderNumerologyReportDraft} from './numerology-report-pdf-draft';
import {validateChartContext,type PersonalizedMapReport} from './report-personalization';
export const REPORT_KINDS=['astrocartography','natal','love','numerology'] as const;
export type ReportKind=typeof REPORT_KINDS[number];
export const REPORT_GENERATOR_VERSION='astro-map-bundle-v1';
function canonical(value:unknown):unknown { if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));return value; }
export function reportInputHash(value:unknown){return crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');}
export async function renderBundleFile(kind:ReportKind,report:PersonalizedMapReport){
 validateChartContext(report);
 const result=kind==='astrocartography'?await renderReportDraft(report,{review:false}):kind==='natal'?await renderNatalReportDraft(report,{review:false}):kind==='love'?await renderLoveReportDraft(report,{review:false}):await renderNumerologyReportDraft({name:report.name,...report.birthData},{review:false});
 const pdf=Buffer.isBuffer(result)?result:result.pdf;
 if(pdf.length<5000||pdf.length>3*1024*1024||pdf.subarray(0,5).toString()!=='%PDF-')throw new Error('Report output failed PDF validation');
 return pdf;
}
