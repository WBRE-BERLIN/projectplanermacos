import { PT, type Measure } from './model';

/** How printed pages look: the house style of WBRE, or plain. */
export type Look = 'wbre' | 'neutral';
export const LOOK_DE: Record<Look, string> = { wbre: 'WBRE', neutral: 'Neutral' };

export interface Palette {
  /** headings, table text */
  ink: string;
  /** secondary text */
  muted: string;
  /** summary bars, frames, table heads */
  dark: string;
  line: string;
  soft: string;
  /** the one accent: today, critical, progress */
  accent: string;
}

export const PALETTES: Record<Look, Palette> = {
  neutral: { ink: '#1f2937', muted: '#6b7280', dark: '#374151', line: '#c5cbd6', soft: '#e7eaef', accent: '#d64545' },
  wbre: { ink: '#201431', muted: '#4B4949', dark: '#201431', line: '#B2B2B2', soft: '#E6E4E9', accent: '#BF503B' },
};

/** What a layout needs of the look; the logo is a PNG data URL, made by `loadBrand`. */
export interface Brand {
  look: Look;
  logo?: string;
  /** width / height of the logo */
  logoRatio: number;
}

export const LOGO_RATIO = 344.31 / 277.04;
export const NEUTRAL: Brand = { look: 'neutral', logoRatio: 1 };
export const FONT_FAMILY: Record<Look, string> = {
  wbre: 'Carlito, Calibri, Helvetica, Arial, sans-serif',
  neutral: 'Helvetica, Arial, "Liberation Sans", sans-serif',
};

let ready: Promise<Brand> | undefined;

/** Loads font and logo of the house style once; the preview needs both before it can measure and draw. */
export function loadBrand(look: Look): Promise<Brand> {
  if (look === 'neutral') return Promise.resolve(NEUTRAL);
  ready ??= (async (): Promise<Brand> => {
    const [regular, bold, svg] = await Promise.all([import('./brand/Carlito-Regular.ttf?url'), import('./brand/Carlito-Bold.ttf?url'), import('./brand/wbre-logo-schwarz.svg?raw')]);
    const faces = [new FontFace('Carlito', `url(${regular.default})`, { weight: '400' }), new FontFace('Carlito', `url(${bold.default})`, { weight: '700' })];
    await Promise.all(faces.map((f) => f.load().then((x) => document.fonts.add(x))));
    return { look: 'wbre', logo: await rasterize(svg.default), logoRatio: LOGO_RATIO };
  })().catch((e) => {
    // the next print dialog tries again
    ready = undefined;
    throw e;
  });
  return ready;
}

/** The logo file, unchanged, as a PNG: that is what both the preview and the PDF can show. */
async function rasterize(svg: string): Promise<string> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Das Logo ließ sich nicht laden.'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = Math.round(1200 / LOGO_RATIO);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

/** The two font files as base64, for embedding in the PDF. */
export async function fontFiles(): Promise<{ regular: string; bold: string }> {
  const [regular, bold] = await Promise.all([import('./brand/Carlito-Regular.ttf?url'), import('./brand/Carlito-Bold.ttf?url')]);
  const b64 = async (url: string) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  return { regular: await b64(regular.default), bold: await b64(bold.default) };
}

let ctx: CanvasRenderingContext2D | null | undefined;

/** Text widths from the browser, in the font the pages are set in. */
export function measureFor(look: Look): Measure {
  return (text, pt, bold) => {
    if (ctx === undefined) ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return text.length * pt * PT * 0.5;
    ctx.font = `${bold ? 'bold ' : ''}100px ${FONT_FAMILY[look]}`;
    return (ctx.measureText(text).width / 100) * pt * PT;
  };
}
