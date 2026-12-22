import { forwardRef } from 'react';
import { fontFiles, type Look } from './brand';
import { PT, type Page } from './model';

/** A page drawn as SVG in millimetres: the preview shows exactly what goes into the PDF. */
export const PageSvg = forwardRef<SVGSVGElement, { page: Page; width: number; font?: string }>(function PageSvg({ page, width, font }, ref) {
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${page.w} ${page.h}`} width={width} height={(width * page.h) / page.w} className="print-page" fontFamily={font ?? 'Helvetica, Arial, "Liberation Sans", sans-serif'}>
      <rect x={0} y={0} width={page.w} height={page.h} fill="#ffffff" />
      {page.items.map((it, i) => {
        if (it.k === 'rect') return <rect key={i} x={it.x} y={it.y} width={it.w} height={it.h} rx={it.r} fill={it.fill ?? 'none'} stroke={it.stroke} strokeWidth={it.stroke ? (it.lw ?? 0.2) : undefined} />;
        if (it.k === 'line') return <line key={i} x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={it.stroke} strokeWidth={it.lw} strokeDasharray={it.dash?.join(' ')} />;
        if (it.k === 'poly') return <polygon key={i} points={it.pts.join(' ')} fill={it.fill ?? 'none'} stroke={it.stroke} strokeWidth={it.stroke ? (it.lw ?? 0.2) : undefined} />;
        if (it.k === 'image') return <image key={i} x={it.x} y={it.y} width={it.w} height={it.h} href={it.src} preserveAspectRatio="xMinYMid meet" />;
        return (
          <text key={i} x={it.x} y={it.y} fontSize={it.size * PT} fontWeight={it.bold ? 700 : 400} fill={it.color ?? '#000'} textAnchor={it.align === 'right' ? 'end' : it.align === 'center' ? 'middle' : 'start'}>
            {it.text}
          </text>
        );
      })}
    </svg>
  );
});

/** Renders an SVG element into a PNG, at most `maxPx` wide or high. */
export async function svgToPng(svg: SVGSVGElement, page: Page, maxPx = 6000, look: Look = 'neutral'): Promise<Blob> {
  const scale = Math.min(8, maxPx / Math.max(page.w, page.h));
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('width', String(Math.round(page.w * scale)));
  clone.setAttribute('height', String(Math.round(page.h * scale)));
  if (look === 'wbre') {
    // an SVG drawn as an image cannot see the fonts of the document, so it carries its own
    const f = await fontFiles();
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = `@font-face{font-family:Carlito;font-weight:400;src:url(data:font/ttf;base64,${f.regular})}@font-face{font-family:Carlito;font-weight:700;src:url(data:font/ttf;base64,${f.bold})}`;
    clone.insertBefore(style, clone.firstChild);
  }
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Das Bild konnte nicht erzeugt werden.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(page.w * scale);
    canvas.height = Math.round(page.h * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Das Bild konnte nicht erzeugt werden.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
