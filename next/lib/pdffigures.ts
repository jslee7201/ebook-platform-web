// PDF 원고 속 이미지와 [그림 N-M] 설명 줄 짝짓기 (순수 함수 — React·Supabase 없음)
export type Box = { x: number; y: number; w: number; h: number }; // 쪽 비율 0~1, 위에서부터 y
export type PageImage = { page: number; key: string; box: Box; pxW: number; pxH: number };
export type CaptionBlock = { seq: number; page: number; type: string; text: string; bbox: Box | null; order: number };
export type Caption = { no: string; caption: string; page: number; seq: number };
export type Pairing = {
  figures: { no: string; caption: string; page: number; images: PageImage[] }[];
  orphans: PageImage[];
  noImage: Caption[];
};

const CAPTION_RE = /^\s*\[그림\s+(.+?)\]\s*(.*)$/;
// 의학서처럼 괄호 없는 설명 줄('그림 1.1 …', 'Fig. 1.1 …'). 본문 문장과 헷갈리지 않게 변환기가 '그림 설명'으로 정한 블록에만 씀
const CAPTION_PLAIN = /^\s*(?:그림|Fig(?:ure|\.)?)\s*(\d+(?:[.-]\d+)*)\.?(?:\s+(.*))?$/i;
const TOL = 0.02; // 이미지 아래 가장자리와 설명 위 가장자리 비교 여유

export function normNo(s: string): string {
  return s.trim().replace(/[–—]/g, '-').replace(/\s+/g, ' ');
}

export function parseCaption(text: string, type = ''): { no: string; caption: string } | null {
  const line = (text ?? '').split(/\r?\n/)[0];
  const m = CAPTION_RE.exec(line) || (type === 'caption' ? CAPTION_PLAIN.exec(line) : null);
  if (!m) return null;
  const no = normNo(m[1]);
  if (!no) return null;
  return { no, caption: (m[2] ?? '').trim() };
}

export function captionsOf(blocks: CaptionBlock[]): (Caption & { box: Box | null; order: number })[] {
  const out: (Caption & { box: Box | null; order: number })[] = [];
  for (const b of blocks) {
    if (b.type === 'skip') continue;
    const c = parseCaption(b.text, b.type);
    if (!c) continue;
    out.push({ ...c, page: b.page, seq: b.seq, box: b.bbox, order: b.order });
  }
  return out;
}

export function keepImage(img: PageImage): boolean {
  if (img.pxW < 150 || img.pxH < 150) return false;
  return img.box.w * img.box.h >= 0.03;
}

type Cap = Caption & { box: Box | null; order: number };
const capY = (c: Cap) => (c.box ? c.box.y : 1);
const bottom = (i: PageImage) => i.box.y + i.box.h;
const capCmp = (a: Cap, b: Cap) => capY(a) - capY(b) || a.order - b.order || a.seq - b.seq;
const isBelow = (c: Cap, i: PageImage) => capY(c) >= bottom(i) - TOL;
const xOverlap = (c: Cap, i: PageImage) =>
  !!c.box && c.box.x < i.box.x + i.box.w && i.box.x < c.box.x + c.box.w;

function nearestBelow(img: PageImage, caps: Cap[]): Cap | null {
  const below = caps.filter((c) => c.page === img.page && isBelow(c, img));
  if (!below.length) return null;
  const pool = below.filter((c) => xOverlap(c, img));
  return (pool.length ? pool : below).sort(capCmp)[0];
}

function sortImages(imgs: PageImage[]): PageImage[] {
  const out: PageImage[] = [];
  const pages = [...new Set(imgs.map((i) => i.page))].sort((a, b) => a - b);
  for (const p of pages) {
    const rows: { top: number; bot: number; items: PageImage[] }[] = [];
    for (const i of imgs.filter((x) => x.page === p).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
      const row = rows.find((r) => i.box.y < r.bot && r.top < bottom(i));
      if (row) { row.items.push(i); row.top = Math.min(row.top, i.box.y); row.bot = Math.max(row.bot, bottom(i)); }
      else rows.push({ top: i.box.y, bot: bottom(i), items: [i] });
    }
    for (const r of rows) out.push(...r.items.sort((a, b) => a.box.x - b.box.x));
  }
  return out;
}

export function pairImages(images: PageImage[], blocks: CaptionBlock[]): Pairing {
  const kept = images.filter(keepImage);
  const pagesOf = new Map<string, Set<number>>();
  for (const i of kept) (pagesOf.get(i.key) ?? pagesOf.set(i.key, new Set()).get(i.key)!).add(i.page);
  const orphans: PageImage[] = [];
  const seenRepeat = new Set<string>();
  const cands: PageImage[] = [];
  for (const i of kept) {
    if ((pagesOf.get(i.key)?.size ?? 0) >= 2) {
      if (!seenRepeat.has(i.key)) { seenRepeat.add(i.key); orphans.push(i); }
    } else cands.push(i);
  }

  const caps = captionsOf(blocks);
  const assigned = new Map<number, PageImage[]>(); // caption seq → images
  const put = (c: Cap, i: PageImage) => assigned.set(c.seq, [...(assigned.get(c.seq) ?? []), i]);

  for (const i of cands) {
    const c = nearestBelow(i, caps);
    if (c) { put(c, i); continue; }
    // 쪽에 남은 설명이 없음 → 다음 쪽 첫 설명 줄로 넘김(그 위에 이미지가 없을 때만)
    const next = caps.filter((x) => x.page === i.page + 1).sort(capCmp)[0];
    if (next && !cands.some((o) => o.page === next.page && isBelow(next, o))) put(next, i);
    else orphans.push(i);
  }

  const figures: Pairing['figures'] = [];
  const noImage: Caption[] = [];
  for (const c of [...caps].sort((a, b) => a.page - b.page || capCmp(a, b))) {
    const imgs = assigned.get(c.seq);
    if (imgs?.length) figures.push({ no: c.no, caption: c.caption, page: c.page, images: sortImages(imgs) });
    else noImage.push({ no: c.no, caption: c.caption, page: c.page, seq: c.seq });
  }
  return { figures, orphans, noImage };
}

export function fileNameFor(no: string, index: number): string {
  return `PDF-${normNo(no).replace(/\s+/g, '')}-${index}.jpg`;
}

const isPdfFile = (n: string) => n.startsWith('PDF-');

export function mergeSourceFiles(existing: string[] | null, fresh: string[]): string[] {
  return [...(existing ?? []).filter((n) => !isPdfFile(n)), ...fresh];
}

export function staleFiles(existing: string[] | null, fresh: string[]): string[] {
  return (existing ?? []).filter((n) => isPdfFile(n) && !fresh.includes(n));
}
