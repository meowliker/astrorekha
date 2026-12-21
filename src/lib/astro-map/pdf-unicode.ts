/** Server-only Unicode shaping for the approved jsPDF layouts.
 * Fontkit applies script-specific shaping; bidi-js orders mixed-direction runs.
 * Vector glyphs avoid PDF viewer font substitution. ActualText preserves the exact name.
 */
import fs from "node:fs";
import path from "node:path";
import { create, type Font, type GlyphRun } from "fontkit";
import bidiFactory from "bidi-js";
import type { jsPDF } from "jspdf";

const bidi = bidiFactory();
const names = ["NotoSans", "NotoSansDevanagari", "NotoSansArabic", "NotoSansHebrew", "NotoSansBengali", "NotoSansTamil", "NotoSansTelugu", "NotoSansKannada", "NotoSansMalayalam", "NotoSansGujarati", "NotoSansGurmukhi", "NotoSansThai", "NotoSansKhmer", "NotoSansMyanmar", "NotoSansSinhala", "NotoSansCJKjp"];
const fonts = new Map<string, Font>();
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const hasUnicode = (text: string) => /[^\x20-\x7e\n]/.test(text);
function font(name: string) {
  if (!fonts.has(name)) fonts.set(name, create(fs.readFileSync(path.join(process.cwd(), "assets/pdf-fonts", `${name}-Regular.${name === "NotoSansCJKjp" ? "otf" : "ttf"}`))) as Font);
  return fonts.get(name)!;
}
function supports(f: Font, text: string) {
  return [...text].every(c => /[\u200c\u200d\ufe0e\ufe0f]/.test(c) || f.hasGlyphForCodePoint(c.codePointAt(0)!));
}
type Run = { start: number; end: number; f: Font; level: number; text: string; shaped?: GlyphRun };
function shape(text: string) {
  const levels = bidi.getEmbeddingLevels(text), indices = bidi.getReorderedIndices(text, levels);
  const runs: Run[] = [];
  for (const part of segmenter.segment(text)) {
    const previous = runs.at(-1), level = levels.levels[part.index];
    const f = previous && supports(previous.f, part.segment) ? previous.f : names.map(name => () => font(name)).reduce<Font | undefined>((found, next) => found || (supports(next(), part.segment) ? next() : undefined), undefined);
    if (!f) throw new Error("PDF font coverage is unavailable for a supplied character");
    if (previous && previous.f === f && previous.level === level) { previous.text += part.segment; previous.end = part.index + part.segment.length; }
    else runs.push({ start: part.index, end: part.index + part.segment.length, f, level, text: part.segment });
  }
  const visual = new Map(indices.map((original, visual) => [original, visual]));
  runs.sort((a,b) => Math.min(...Array.from({length:a.end-a.start},(_,i)=>visual.get(a.start+i)!)) - Math.min(...Array.from({length:b.end-b.start},(_,i)=>visual.get(b.start+i)!)));
  for (const run of runs) {
    run.shaped = run.f.layout(run.text, undefined, undefined, undefined, run.level % 2 ? "rtl" : "ltr");
    if (run.shaped.glyphs.some(g => g.id === 0)) throw new Error("PDF shaping produced a missing glyph");
  }
  return runs;
}
const utf16hex = (text: string) => "FEFF" + Array.from({length:text.length},(_,i)=>text.charCodeAt(i).toString(16).padStart(4,"0")).join("");

export function installUnicodeText(doc: jsPDF) {
  const originalText = doc.text.bind(doc), originalWidth = doc.getTextWidth.bind(doc), originalSplit = doc.splitTextToSize.bind(doc);
  const scale = () => doc.getFontSize() / doc.internal.scaleFactor;
  const width = (text: string) => shape(text).reduce((total, r) => total + r.shaped!.positions.reduce((sum,p)=>sum+p.xAdvance,0) / r.f.unitsPerEm,0) * scale();
  doc.getTextWidth = (text: string) => hasUnicode(text) ? width(text) : originalWidth(text);
  doc.splitTextToSize = (text: string | string[], maxWidth: number, options?: unknown) => {
    const value = Array.isArray(text) ? text.join("\n") : text;
    if (!hasUnicode(value)) return originalSplit(value, maxWidth, options);
    const lines: string[] = [];
    for (const paragraph of value.split("\n")) {
      let line = "";
      for (const { segment } of segmenter.segment(paragraph)) {
        if (line && width(line + segment) > maxWidth) {
          const space = line.lastIndexOf(" ");
          if (space > 0) { lines.push(line.slice(0,space)); line = line.slice(space+1) + segment; }
          else { lines.push(line); line = segment; }
        } else line += segment;
      }
      lines.push(line);
    }
    return lines;
  };
  doc.text = ((value: string | string[], x: number, y: number, options: {align?:string;lineHeightFactor?:number} = {}) => {
    const lines = Array.isArray(value) ? value : value.split("\n");
    if (!lines.some(hasUnicode)) return originalText(value, x, y, options as Parameters<typeof doc.text>[3]);
    for (const [n,line] of lines.entries()) {
      const baseline = y + n * scale() * (options.lineHeightFactor || doc.getLineHeightFactor());
      if (!hasUnicode(line)) { originalText(line,x,baseline,options as Parameters<typeof doc.text>[3]); continue; }
      let cursor = x - (options.align === "center" ? width(line)/2 : options.align === "right" ? width(line) : 0);
      doc.saveGraphicsState(); doc.setFillColor(doc.getTextColor());
      // ActualText is the original logical string, not visual-order glyph IDs or a transliteration.
      (doc.internal as typeof doc.internal & {write:(value:string)=>void}).write(`/Span << /ActualText <${utf16hex(line)}> >> BDC`);
      for (const run of shape(line)) {
        const factor = scale()/run.f.unitsPerEm;
        for (let i=0;i<run.shaped!.glyphs.length;i++) {
          const glyph=run.shaped!.glyphs[i], position=run.shaped!.positions[i];
          let lastX=0,lastY=0;
          const point=(a:number,b:number)=>[cursor+(a+position.xOffset)*factor,baseline-(b+position.yOffset)*factor];
          const ops: {op:string;c:number[]}[]=[];
          for(const command of glyph.path.commands) {
            const a=command.args;
            if(command.command==='moveTo'||command.command==='lineTo') { ops.push({op:command.command==='moveTo'?'m':'l',c:point(a[0],a[1])});lastX=a[0];lastY=a[1]; }
            else if(command.command==='quadraticCurveTo') { ops.push({op:'c',c:[...point(lastX+2/3*(a[0]-lastX),lastY+2/3*(a[1]-lastY)),...point(a[2]+2/3*(a[0]-a[2]),a[3]+2/3*(a[1]-a[3])),...point(a[2],a[3])]});lastX=a[2];lastY=a[3]; }
            else if(command.command==='bezierCurveTo') { ops.push({op:'c',c:[...point(a[0],a[1]),...point(a[2],a[3]),...point(a[4],a[5])]});lastX=a[4];lastY=a[5]; }
            else ops.push({op:'h',c:[]});
          }
          if(ops.length) doc.path(ops).fill();
          cursor += position.xAdvance*factor;
        }
      }
      (doc.internal as typeof doc.internal & {write:(value:string)=>void}).write("EMC"); doc.restoreGraphicsState();
    }
    return doc;
  }) as typeof doc.text;
  return doc;
}

export const readablePdfText = (value: string) => value.normalize("NFC").replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g," - ");

/** Fit supplied names/places inside their reserved area without dropping characters. */
export function fittedPdfFontSize(doc:jsPDF,value:string,width:number,height:number,maxSize:number) {
 let size=maxSize;
 while(size>5){doc.setFontSize(size);if(doc.splitTextToSize(readablePdfText(value),width).length*size*.48<=height)return size;size-=.5;}
 throw new Error('Supplied text does not fit the report layout');
}
