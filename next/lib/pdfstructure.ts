// PDF 원고의 heading 블록에 제목 단계(부·장·소제목·장면 구분·뺌)를 자동 지정하는 순수 함수.
// 규칙: docs/superpowers/specs/2026-12-17-pdf-structure-design.md 5.2·10절 6항.

export type PdfBlock = {
  seq: number; page: number | null; type: string; text: string | null;
  infer_rule: string | null; infer_confidence: string | null; confirmed_at: string | null;
  meta: Record<string, unknown> | null;
};
export type BlockPatch = {
  seq: number; type: string; text?: string; infer_rule: string;
  infer_confidence: '높음' | '중간'; meta: Record<string, unknown>;
};

export const PDF_TYPES: Record<string, string> = {
  part: '부', h1: '장', h2: '소제목', h3: '작은 제목', break: '장면 구분', skip: '뺌', para: '본문', dialog: '대화',
};

export function isPdfName(filename: string): boolean {
  return /\.pdf$/i.test((filename || '').trim());
}

type Verdict = { type: string; rule: string; conf: '높음' | '중간' };

const RE_PART = /^\d+\s*부$/;
const RE_CHAPTER = /^\d+\s*장\s*[.:]?/;
const RE_BREAK = /^[\s·•∙・*＊\-–—―_.]{1,12}$/;
const RE_TOC = /^(목차|차례)$/;
const UNNUMBERED = ['추천의 글', '프롤로그', '들어가며', '머리말', '에필로그', '나가며', '참고문헌'];
const RE_RESEARCH = /^연구 이야기\s*\d/;

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const isBreakShape = (t: string) => t.length > 0 && RE_BREAK.test(t) && /[^\s]/.test(t);

function isCandidate(b: PdfBlock): boolean {
  if ((b.infer_rule || '').startsWith('PDF: 원본 대조')) return false;   // 원본 PDF와 대조해 정한 단계는 다시 추정하지 않음
  return !b.confirmed_at && (b.type === 'heading' || (b.meta != null && typeof b.meta.orig === 'string'));
}
const origType = (b: PdfBlock) => (b.meta && typeof b.meta.orig === 'string' ? (b.meta.orig as string) : b.type);
const origText = (b: PdfBlock) => (b.meta && typeof b.meta.orig_text === 'string' ? (b.meta.orig_text as string) : (b.text ?? ''));

export function classifyPdf(input: PdfBlock[]): BlockPatch[] {
  const blocks = [...input].sort((a, b) => a.seq - b.seq);
  const n = blocks.length;
  // 후보와 그 원래 상태
  const cand = blocks.map(isCandidate);
  const oType = blocks.map(origType);
  const oText = blocks.map(origText);
  const isOrigHeading = (i: number) => cand[i] && oType[i] === 'heading';

  const verdict: (Verdict | null)[] = new Array(n).fill(null);
  const newText: (string | null)[] = new Array(n).fill(null);

  // 0) 장 하나짜리 원고(번역서를 장마다 나눈 PDF): 첫 쪽 본문 앞에 '제목'과 숫자뿐인 줄이 나란히 있으면
  //    그 제목이 장. 다른 부·장·목차 제목이 있으면 책 전체 원고로 보고 쓰지 않음
  let single = false;
  if (n && !blocks.some((_, i) => isOrigHeading(i) && [RE_PART, RE_CHAPTER, RE_TOC].some(r => r.test(clean(oText[i])))) && !blocks.some(b => b.type === 'part' || (b.confirmed_at && b.type === 'h1'))) {
    const top: number[] = [];
    for (let i = 0; i < n && isOrigHeading(i) && blocks[i].page === 1; i++) top.push(i);
    const no = top.find(i => /^\d{1,2}$/.test(clean(oText[i])));
    const title = top.find(i => i !== no);
    if (no !== undefined && title !== undefined && Math.min(no, title) === 0 && Math.abs(no - title) === 1) {
      single = true;
      const t = clean(oText[title]);
      verdict[title] = { type: 'h1', rule: 'PDF: 장 제목(첫 쪽)', conf: '중간' };
      if (/[가-힣]/.test(t)) newText[title] = `${+clean(oText[no])}장 ${t}`;
      verdict[no] = { type: 'skip', rule: 'PDF: 장 번호', conf: '중간' };
      const sub = Math.max(no, title) + 1;   // 바로 다음 줄이 영문 제목이면(번역서의 원제) 뺌
      if (/[가-힣]/.test(t) && top.includes(sub) && !/[가-힣]/.test(oText[sub])) verdict[sub] = { type: 'skip', rule: 'PDF: 장 원제', conf: '중간' };
    }
  }

  // 1) 제목 블록 규칙 (부 → 장 → 장면 구분 → 목차·책 제목 → 번호 없는 장 → 소제목)
  for (let i = 0; i < n; i++) {
    if (!isOrigHeading(i) || verdict[i]) continue;
    const t = clean(oText[i]);
    // 사람이 확인한 합친 부 제목의 둘째 줄은 계속 뺌으로 둔다
    const prev = i > 0 ? blocks[i - 1] : null;
    if (prev && prev.confirmed_at && prev.meta && typeof prev.meta.orig_text === 'string'
        && blocks[i].infer_rule === 'PDF: 부 제목 둘째 줄' && prev.page != null && prev.page === blocks[i].page) {
      verdict[i] = { type: 'skip', rule: 'PDF: 부 제목 둘째 줄', conf: '높음' };
      continue;
    }
    if (RE_PART.test(t)) {
      verdict[i] = { type: 'part', rule: 'PDF: 부 제목', conf: '높음' };
      const j = i + 1;
      if (j < n && isOrigHeading(j)) {
        const t2 = clean(oText[j]);
        const samePage = blocks[i].page != null && blocks[i].page === blocks[j].page;
        if (samePage && t2 && !RE_PART.test(t2) && !RE_CHAPTER.test(t2) && !isBreakShape(t2) && !RE_TOC.test(t2)) {
          newText[i] = `${t} ${t2}`;
          verdict[j] = { type: 'skip', rule: 'PDF: 부 제목 둘째 줄', conf: '높음' };
        }
      }
      continue;
    }
    if (RE_CHAPTER.test(t)) { verdict[i] = { type: 'h1', rule: 'PDF: 장 제목', conf: '높음' }; continue; }
    if (isBreakShape(t)) { verdict[i] = { type: 'break', rule: 'PDF: 장면 구분', conf: '높음' }; continue; }
    if (RE_TOC.test(t)) { verdict[i] = { type: 'skip', rule: 'PDF: 목차 제목', conf: '중간' }; continue; }
    if (i === 0 && blocks[i].page === 1) { verdict[i] = { type: 'skip', rule: 'PDF: 책 제목(첫 쪽)', conf: '중간' }; continue; }
    if (!single && (UNNUMBERED.some((p) => t.startsWith(p)) || RE_RESEARCH.test(t))) {
      verdict[i] = { type: 'h1', rule: 'PDF: 번호 없는 장', conf: '중간' }; continue;
    }
    verdict[i] = { type: 'h2', rule: 'PDF: 소제목', conf: '중간' };
  }

  // 2) 목차 쪽: '목차' 제목의 쪽부터, 뒤 3쪽 안에서 첫 블록이 부·장·소제목·장면 구분인 쪽 바로 앞 쪽까지.
  //    범위 안의 확정 전 블록은 모두 뺌(목차 제목·책 제목은 '중간' 그대로, 나머지는 '높음').
  const tocIdx = blocks.findIndex((_, i) => verdict[i]?.rule === 'PDF: 목차 제목');
  if (tocIdx >= 0 && blocks[tocIdx].page != null) {
    const tocPage = blocks[tocIdx].page as number;
    const STARTS = new Set(['part', 'h1', 'h2', 'break']);
    let endPage = tocPage;
    for (let p = tocPage + 1; p <= tocPage + 3; p++) {
      const first = blocks.findIndex((x) => x.page === p);
      if (first < 0) continue;
      const t = verdict[first] ? verdict[first]!.type : blocks[first].type;
      if (STARTS.has(t)) break;
      endPage = p;
    }
    for (let i = 0; i < n; i++) {
      const p = blocks[i].page;
      if (blocks[i].confirmed_at || p == null || p < tocPage || p > endPage) continue;
      const r = verdict[i]?.rule;
      if (r === 'PDF: 목차 제목' || r === 'PDF: 책 제목(첫 쪽)') continue;
      cand[i] = true; // 제목이 아닌 목차 줄도 뺌 대상(원래 종류는 meta.orig에 남음)
      newText[i] = null;
      verdict[i] = { type: 'skip', rule: 'PDF: 목차 쪽', conf: '높음' };
    }
  }

  // 3) 바뀌는 블록만 패치
  const out: BlockPatch[] = [];
  for (let i = 0; i < n; i++) {
    if (!cand[i]) continue;
    const b = blocks[i];
    const v: Verdict = verdict[i] ?? { type: oType[i], rule: 'PDF: 원래대로', conf: '높음' };
    const text = newText[i] ?? oText[i];
    const changed = b.type !== v.type || (b.text ?? '') !== text || b.infer_rule !== v.rule || b.infer_confidence !== v.conf;
    if (!changed) continue;
    const meta: Record<string, unknown> = { ...(b.meta ?? {}), orig: oType[i] };
    if (newText[i] != null) meta.orig_text = oText[i]; else delete meta.orig_text;
    const patch: BlockPatch = { seq: b.seq, type: v.type, infer_rule: v.rule, infer_confidence: v.conf, meta };
    if ((b.text ?? '') !== text) patch.text = text;
    out.push(patch);
  }
  return out;
}
