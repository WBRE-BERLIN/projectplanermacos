import { fontFiles, type Look } from './brand';
import { PT, type Measure, type Page } from './model';

/** Characters the built-in PDF fonts can show (Windows-1252); others are replaced. */
const REPLACE: Record<string, string> = { '→': '->', '←': '<-', '✓': 'x', '≥': '>=', '≤': '<=', '▸': '>', '▾': 'v', '\u202f': ' ', '\u2009': ' ' };
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

export function pdfText(text: string): string {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 256 || CP1252_EXTRA.includes(ch)) out += ch;
    else out += REPLACE[ch] ?? '?';
  }
  return out;
}

/** Writes the pages as a vector PDF, one PDF page per sheet in its true size. */
export async function toPdf(pages: Page[], title: string, look: Look = 'neutral'): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const first = pages[0];
  const doc = new jsPDF({ unit: 'mm', format: [first.w, first.h], orientation: first.w > first.h ? 'landscape' : 'portrait', compress: true });
  doc.setProperties({ title, creator: 'ProjectPlaner' });
  // the house font is embedded; it also covers characters the built-in fonts lack
  const own = look === 'wbre';
  if (own) {
    const f = await fontFiles();
    doc.addFileToVFS('Carlito-Regular.ttf', f.regular);
    doc.addFont('Carlito-Regular.ttf', 'Carlito', 'normal');
    doc.addFileToVFS('Carlito-Bold.ttf', f.bold);
    doc.addFont('Carlito-Bold.ttf', 'Carlito', 'bold');
  }
  const family = own ? 'Carlito' : 'helvetica';
  pages.forEach((page, i) => {
    if (i) doc.addPage([page.w, page.h], page.w > page.h ? 'landscape' : 'portrait');
    for (const it of page.items) {
      if (it.k === 'rect') {
        if (it.fill) doc.setFillColor(it.fill);
        if (it.stroke) {
          doc.setDrawColor(it.stroke);
          doc.setLineWidth(it.lw ?? 0.2);
        }
        const style = it.fill && it.stroke ? 'FD' : it.fill ? 'F' : 'S';
        if (it.r) doc.roundedRect(it.x, it.y, it.w, it.h, Math.min(it.r, it.w / 2, it.h / 2), Math.min(it.r, it.w / 2, it.h / 2), style);
        else doc.rect(it.x, it.y, it.w, it.h, style);
      } else if (it.k === 'line') {
        doc.setDrawColor(it.stroke);
        doc.setLineWidth(it.lw);
        doc.setLineDashPattern(it.dash ?? [], 0);
        doc.line(it.x1, it.y1, it.x2, it.y2);
        if (it.dash) doc.setLineDashPattern([], 0);
      } else if (it.k === 'poly') {
        if (it.fill) doc.setFillColor(it.fill);
        if (it.stroke) {
          doc.setDrawColor(it.stroke);
          doc.setLineWidth(it.lw ?? 0.2);
        }
        const rel: [number, number][] = [];
        for (let k = 2; k < it.pts.length; k += 2) rel.push([it.pts[k] - it.pts[k - 2], it.pts[k + 1] - it.pts[k - 1]]);
        doc.lines(rel, it.pts[0], it.pts[1], [1, 1], it.fill && it.stroke ? 'FD' : it.fill ? 'F' : 'S', true);
      } else if (it.k === 'image') {
        try {
          doc.addImage(it.src, /^data:image\/jpe?g/i.test(it.src) ? 'JPEG' : 'PNG', it.x, it.y, it.w, it.h);
        } catch {
          // an image the PDF cannot take is left out
        }
      } else {
        doc.setFont(family, it.bold ? 'bold' : 'normal');
        doc.setFontSize(it.size);
        doc.setTextColor(it.color ?? '#000000');
        doc.text(own ? it.text : pdfText(it.text), it.x, it.y, { align: it.align ?? 'left' });
      }
    }
  });
  return new Uint8Array(doc.output('arraybuffer'));
}

let ctx: CanvasRenderingContext2D | null | undefined;

/** Text widths from the browser, with the metrics of Helvetica/Arial as used in the PDF. */
export const measureText: Measure = (text, pt, bold) => {
  if (ctx === undefined) ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return text.length * pt * PT * 0.5;
  ctx.font = `${bold ? 'bold ' : ''}100px Helvetica, Arial, "Liberation Sans", sans-serif`;
  return (ctx.measureText(text).width / 100) * pt * PT;
};
