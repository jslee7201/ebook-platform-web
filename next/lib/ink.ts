// 도수(1도·2도·4도) 색 규칙 — React·Supabase 없는 순수 함수.
export type Inks = 1 | 2 | 4;
export type Ink = { inks: Inks; spot?: { hex: string; name: string }; downgraded?: boolean };
type RGBA = { r: number; g: number; b: number; a: number };

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const TINTS = [100, 80, 60, 40, 20, 10];
// 채도 기준. 계획서는 0.15였으나, 시험의 연한 청회색(217,221,229; HSL S≈0.19)이 회색으로 남아야 해서 0.2로 둠.
const SAT_MIN = 0.2;
const SPREAD_MIN = 8; // 흰색 근처 중립색(#fafbfc·#f3f7f8 차이 2~5)은 HSL 채도가 부풀어 오르므로 채널 차이도 본다. 옅은 색 상자(#e8f1f3 차이 11)는 별색 농도로 남긴다

export function inkOf(pod: Record<string, unknown> | null | undefined): Ink | null {
  const n = pod ? Number(pod.inks) : NaN;
  if (n !== 1 && n !== 2 && n !== 4) return null;
  if (n !== 2) return { inks: n };
  const s = pod!.spot as { hex?: unknown; name?: unknown } | null | undefined;
  const hex = s && typeof s.hex === 'string' ? s.hex.trim() : '';
  if (!HEX_RE.test(hex)) return { inks: 1, downgraded: true };
  return { inks: 2, spot: { hex, name: typeof s!.name === 'string' ? s!.name : '' } };
}

function hexRgb(hex: string): [number, number, number] | null {
  const m = HEX_RE.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function parseColor(css: string): RGBA | null {
  const s = String(css ?? '').trim().toLowerCase();
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (s[0] === '#') { const c = hexRgb(s); return c ? { r: c[0], g: c[1], b: c[2], a: 1 } : null; }
  const m = /^rgba?\(\s*([^)]*)\)$/.exec(s);
  if (!m) return null;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const ch = (t: string) => (t.endsWith('%') ? parseFloat(t) * 2.55 : parseFloat(t));
  const [r, g, b] = parts.slice(0, 3).map(ch);
  let a = 1;
  if (parts[3] !== undefined) a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  if ([r, g, b, a].some(v => !Number.isFinite(v))) return null;
  const cl = (v: number) => Math.min(255, Math.max(0, v));
  return { r: cl(r), g: cl(g), b: cl(b), a: Math.min(1, Math.max(0, a)) };
}

function hsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const R = r / 255, G = g / 255, B = b / 255;
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
  const l = (mx + mn) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (mx === R) h = ((G - B) / d) % 6; else if (mx === G) h = (B - R) / d + 2; else h = (R - G) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return { h, s, l };
}

const rgbStr = (r: number, g: number, b: number) => `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;

function tintRgb(hex: string, pct: number): [number, number, number] {
  const c = hexRgb(hex) ?? [0, 0, 0];
  const p = pct / 100;
  return [255 - (255 - c[0]) * p, 255 - (255 - c[1]) * p, 255 - (255 - c[2]) * p];
}

export function spotTint(hex: string, pct: number): string {
  return rgbStr(...tintRgb(hex, pct));
}

export function mapColor(css: string, ink: Ink): string | null {
  if (ink.inks === 4) return null;
  const c = parseColor(css);
  if (!c || c.a === 0) return null;
  const r = Math.round(c.r * c.a + 255 * (1 - c.a)), g = Math.round(c.g * c.a + 255 * (1 - c.a)), b = Math.round(c.b * c.a + 255 * (1 - c.a));
  const { s, l } = hsl(r, g, b);
  if (l <= 0.2) return rgbStr(0, 0, 0); // 거의 검정은 채도 무관 #000
  if (ink.inks === 1 || !ink.spot || s < SAT_MIN || Math.max(r, g, b) - Math.min(r, g, b) < SPREAD_MIN) return rgbStr(l * 255, l * 255, l * 255);
  if (l <= 0.35) return spotTint(ink.spot.hex, 100);
  let best = 100, bd = Infinity;
  for (const p of TINTS) {
    const t = tintRgb(ink.spot.hex, p);
    const d = Math.abs(hsl(Math.round(t[0]), Math.round(t[1]), Math.round(t[2])).l - l);
    if (d < bd) { bd = d; best = p; }
  }
  return spotTint(ink.spot.hex, best);
}

export function isInkColor(css: string, ink: Ink): boolean {
  if (ink.inks === 4) return true;
  const c = parseColor(css);
  if (!c) return false;
  if (c.a === 0) return true;
  if (c.a < 0.999) return false; // 반투명은 불투명으로 합치기 전까지 도수 색이 아님
  if (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) <= 1) return true;
  if (ink.inks === 1 || !ink.spot) return false;
  return TINTS.some(p => {
    const t = parseColor(spotTint(ink.spot!.hex, p))!;
    return Math.max(Math.abs(t.r - c.r), Math.abs(t.g - c.g), Math.abs(t.b - c.b)) <= 3;
  });
}

export function figureRisk(px: Uint8ClampedArray): { satRatio: number; hues: number; suspect: boolean } {
  let total = 0, sat = 0;
  const bins = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    total++;
    const { h, s, l } = hsl(px[i], px[i + 1], px[i + 2]);
    if (s >= 0.35 && l >= 0.15 && l <= 0.9) { sat++; bins[Math.floor(((h + 30) % 360) / 60)]++; }
  }
  if (!total) return { satRatio: 0, hues: 0, suspect: false };
  const satRatio = sat / total;
  const hues = bins.filter(n => n / total >= 0.02).length;
  return { satRatio, hues, suspect: satRatio >= 0.05 && hues >= 2 };
}

// 별색이 아주 밝은지(지각 밝기 ≥ 0.75; HSL L은 순수 노랑이 0.5라 노랑을 못 잡음) — 글자색으로 쓰면 읽기 어려움.
export function isBrightSpot(hex: string): boolean {
  const c = parseColor(hex);
  return !!c && (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255 >= 0.75;
}

/** 마스크로 그린 아이콘(가는 선, 예: 건강 테마 소제목 뇌 아이콘)의 바탕색.
 *  1도에서 회색으로 바꾸면 인쇄 망점 때문에 가는 선이 흐려지므로 먹 100%로. 2도·4도는 일반 규칙(null). */
export function maskIconColor(ink: Ink): string | null {
  return ink.inks === 1 ? 'rgb(0, 0, 0)' : null;
}
