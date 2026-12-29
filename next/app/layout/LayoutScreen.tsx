'use client';
// 학습서 조판: 브라우저 안(iframe)에서 Paged.js로 실제 쪽을 나눠 보고 그림 자리·크기를 정함.
// 쪽 끝·넘김 자리 검사, 펼침면 미리보기, 수동 조정(▲▼·크기·고정), 구조화 원고로 패키지 만들기. 기존 layout.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { LEGACY } from '@/lib/stages';
import { useAuth } from '@/components/AuthProvider';
import { LayoutEngine as LE0 } from '@/lib/engine/layoutengine';
import { PkgBuild as PB0 } from '@/lib/engine/pkgbuild';
import { BOOK_KINDS, defaultsFor, POD_DEFAULTS, type OutputKind } from '@/lib/profiles';
import { inkOf, type Ink } from '@/lib/ink';
import { applyInk, figureRisks, type FigureRisk, type InkResult } from '@/lib/inkdom';
import { decorate, themePkg, buildOutputHtml, layoutKey, printSummary, OUTPUT_POST_CSS, matchKeyChapters, keyBandCss, type KeyChapter } from '@/lib/output';
import { collectHeadings, countFrontPages, type BookInfo, type Heading } from '@/lib/frontmatter';
import { padPages, spineMm, coverGeometry } from '@/lib/pod';
import { buildCoverHtml, ebookCoverHtml, type CoverInfo } from '@/lib/cover';
import { toChapters, type SrcMs } from '@/lib/pdfchapters';
import { buildEpub, unesc } from '@/lib/epub';
import { checkEpub, zipEpub, type CheckItem } from '@/lib/epubCheck';
import { toXhtml, isXml, drawCover, download } from '@/lib/epubBrowser';
import css from './layout.module.css';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Book = { id: string; title: string; book_kind: string | null; subject_field: string | null; language: string | null; author_line: string | null; isbn: string | null; pod: any; cover: any; colophon: any };
type Fig = { id: string; no: string; source_files: string[] | null };
type Img = { url: string; w: number; h: number; variant: string };
type Final = { figure: string; same?: string; fig_page?: number; cite_page?: number; gap_before_mm?: number };
type Turn = { page: number; next: number; turn: boolean; label: string; text: string };
type BuildMs = { id: string; filename: string; convert_status: string; n: number };
type Msg = { text: string; bad?: boolean } | null;
// 마지막으로 그린 본문 미리보기(실제 그림): 그린 조건 key, 본문 쪽수, 목차용 제목·쪽, 그 HTML, 인쇄용 총 쪽수(표지 책등용)
type Rendered = { key: string; pages: number; headings: Heading[]; bodyHtml: string; totalPrint?: number };
// 색 구분 의심 그림 검사(도수 1·2도 미리보기 뒤): 그린 조건 key, 결과(null = 검사 중)
type Risks = { key: string; list: FigureRisk[] | null };

const fmt = (t: string) => new Date(t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
const CLS: Record<string, string> = { '같은 쪽': 'ok', '같은 펼침면': '', '떨어짐': 'bad', '인용 없음': 'warn', '빈칸 40mm 넘음': 'warn', '고정': '' };
const SZ: Record<string, string> = { '': '원래 크기', fs1: '95mm', fs2: '78mm' };
// JS 엔진은 타입 추론이 좁아서 any로 씀
const LayoutEngine: any = LE0;
const PkgBuild: any = PB0;
const KIND_NAME: Record<string, string> = Object.fromEntries(BOOK_KINDS.map(k => [k.key, k.name]));
const THEME_NAME: Record<string, string> = { medical: '메디컬', classic: '클래식', modern: '모던', health: '건강실용서', essay: '에세이' };
const COVER_NEED = '먼저 인쇄용 출력을 만들어 쪽수를 정해 주세요';
const SPINE_NOTE = '책등이 6mm 미만이라 책등 글자를 넣지 않았습니다';
const MONO_NOTE = '흑백 인쇄 설정 — 표지는 보통 컬러이니 인쇄소와 확인';
const INK1_NOTE = '1도 — 본문은 먹 한 가지로 나옵니다';
const INK2_NOTE = '2도 — 먹 + 별색 ';
const INK_DOWN_NOTE = '별색이 없어 1도로 보여 줍니다';
const INK_DIFF_NOTE = '책 정보와 다름(저장 안 됨)';
const OUT_BACK = "미리보기 창은 지금 출력 문서입니다. '현재 배치로 미리보기'를 누르면 본문만으로 돌아옵니다.";

export function LayoutScreen() {
  const { session, profile } = useAuth();
  const uid = session?.user.id ?? null;
  const isAdmin = profile?.role === 'admin';

  const [books, setBooks] = useState<Book[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});   // 학문 분야 id → 이름
  const [cur, setCur] = useState<string | null>(null);
  const [pkgRow, setPkgRow] = useState<any>(undefined);   // undefined = 불러오는 중, null = 패키지 없음
  const [figs, setFigs] = useState<Fig[]>([]);
  const [images, setImages] = useState<Record<string, Img>>({});
  const [tpl, setTpl] = useState('학습서');
  const [size, setSize] = useState('b5');
  const [theme, setTheme] = useState('medical');
  const [keys, setKeys] = useState<KeyChapter[]>([]);
  const [hasKeyCol, setHasKeyCol] = useState(false);
  const [pins, setPins] = useState<Record<string, any>>({});
  const [pinsDirty, setPinsDirty] = useState(false);
  const [pmsg2, setPmsg2] = useState('▲▼로 그림을 한 블록씩 옮기거나 크기를 바꾸면 바로 다시 쪽을 나눠 보여 줍니다. 손댄 그림은 \'고정\'되어, 다음 자동 계산 때도 그 자리·크기를 지킵니다.');
  const [lastState, setLastState] = useState<any>(null);
  const [final, setFinal] = useState<Final[] | null>(null);
  const [report, setReport] = useState<any[]>([]);
  const [turns, setTurns] = useState<Turn[] | null>(null);
  const [runs, setRuns] = useState<any[] | null>(null);
  const [rmsg, setRmsg] = useState('');
  const [pmsg, setPmsg] = useState<Msg>(null);
  const [bar, setBar] = useState(0);
  const [running, setRunning] = useState(false);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [outMode, setOutMode] = useState<OutputKind>('print');
  const [omsg, setOmsg] = useState('');
  const [epubChecks, setEpubChecks] = useState<{ book: string; items: CheckItem[] } | null>(null);   // EPUB 자체 점검 결과
  const [spread, setSpread] = useState(true);
  const [buildMs, setBuildMs] = useState<BuildMs[] | null>(null);
  const [buildPick, setBuildPick] = useState<Record<string, boolean>>({});
  const [plang, setPlang] = useState('en');
  const [pbmsg, setPbmsg] = useState('');
  const frRef = useRef<HTMLIFrameElement>(null);
  const curRef = useRef<string | null>(null);   // 불러오는 사이 책을 바꾸면 이전 결과는 버림
  // 조판 화면에서 고른 도수(저장 안 함). book이 지금 책이 아니면 책 정보의 도수를 씀
  const [inkPick, setInkPick] = useState<{ book: string | null; v: string } | null>(null);
  const [risks, setRisks] = useState<Risks | null>(null);
  const [riskOk, setRiskOk] = useState<Record<string, boolean>>({});   // '확인함' 체크(화면 안에서만)
  const riskRef = useRef<{ key: string; promise: Promise<FigureRisk[]> } | null>(null);   // 마지막 검사(출력 메시지가 기다려 씀)
  useEffect(() => { curRef.current = cur; }, [cur]);

  const opts = () => ({ size, theme, memo: tpl === '학습서' ? 'outer' : 'none', images });

  // ---------- 불러오기 ----------
  useEffect(() => {
    sb.from('books').select('id,title,book_kind,subject_field,language,author_line,isbn,pod,cover,colophon').order('title').then(({ data }) => {
      const b = (data as Book[]) || []; setBooks(b);
      setCur(c => c || (b.find(x => x.title === '사람해부학') || b[0])?.id || null);
    });
    sb.from('subject_fields').select('id,name').then(({ data }) => setFields(Object.fromEntries((data || []).map((f: any) => [f.id, f.name]))));
  }, []);

  const loadRuns = useCallback(async (book: string) => {
    const { data } = await sb.from('layout_runs').select('created_at,pages,trials,seconds,summary,settings,engine').eq('book_id', book).order('created_at', { ascending: false }).limit(10);
    if (curRef.current === book) setRuns(data || []);
  }, []);

  const loadBuildList = useCallback(async (book: string) => {
    setBuildMs(null);
    const { data: ms } = await sb.from('manuscripts').select('id,filename,convert_status,created_at').eq('book_id', book);
    const rows: BuildMs[] = [];
    for (const m of (ms || [])) {
      const { count } = await sb.from('structured_blocks').select('*', { count: 'exact', head: true }).eq('manuscript_id', m.id);
      if (count) rows.push({ ...m, n: count });
    }
    if (curRef.current !== book) return;
    rows.sort((a, b) => a.filename.localeCompare(b.filename, 'en', { numeric: true }));
    setBuildMs(rows); setBuildPick(Object.fromEntries(rows.map(r => [r.id, true])));
  }, []);

  const loadAll = useCallback(async (book: string) => {
    const [p, l, f] = await Promise.all([
      sb.from('layout_packages').select('*').eq('book_id', book).maybeSingle(),
      sb.from('book_layouts').select('*').eq('book_id', book).maybeSingle(),
      sb.from('figures').select('id,no,source_files').eq('book_id', book),
    ]);
    if (curRef.current !== book) return;
    // 저장한 조판 설정이 없으면 책 종류의 기본값(종류가 비어 있으면 전문서)
    const kind = l.data ? null : (await sb.from('books').select('book_kind').eq('id', book).maybeSingle()).data?.book_kind;
    if (curRef.current !== book) return;
    const pr = p.data, lay = l.data || defaultsFor(kind), fg = (f.data as Fig[]) || [];
    // 그림 파일: 수정본이 원본을 덮음
    const imgs: Record<string, Img> = {};
    if (fg.length) {
      const { data } = await sb.from('figure_images').select('*').in('figure_id', fg.map(x => x.id));
      const rows = (data || []).sort((a, b) => (a.variant === '수정본' ? 1 : 0) - (b.variant === '수정본' ? 1 : 0));
      const paths = rows.map(r => r.storage_path);
      const { data: urls } = paths.length ? await sb.storage.from('figure-images').createSignedUrls(paths, 3600) : { data: [] as any[] };
      rows.forEach((r, i) => { if (urls?.[i]?.signedUrl) imgs[r.filename] = { url: urls[i].signedUrl, w: r.natural_w, h: r.natural_h, variant: r.variant }; });
    }
    if (curRef.current !== book) return;
    setPkgRow(pr); setFigs(fg); setImages(imgs);
    setTpl(lay.template); setSize(lay.size); setTheme(lay.theme);
    setKeys(Array.isArray(lay.key_chapters) ? lay.key_chapters : []); setHasKeyCol('key_chapters' in lay);
    const usePins = lay.pins && (!lay.pins_package_version || lay.pins_package_version === pr?.version);
    const pn = usePins ? { ...lay.pins } : {};
    setPins(pn); setPinsDirty(false); setReport([]); setLastState(null); setRendered(null); setOmsg(''); setFinal(null); setTurns(null); setBar(0);
    riskRef.current = null; setRisks(null); setRiskOk({}); setInkPick(null);
    if (lay.pins && Object.keys(lay.pins).length && lay.pins_package_version && pr && lay.pins_package_version !== pr.version) setPmsg2(`저장된 고정 배치는 패키지 v${lay.pins_package_version} 기준이라 지금(v${pr.version})은 쓰지 않습니다.`);
    else if (Object.keys(pn).length) setPmsg2(`고정한 그림 ${Object.keys(pn).length}개: ${Object.keys(pn).join(', ')}. 자동 계산 때 이 자리·크기를 지킵니다.`);
    const want: string[] = pr?.package?.figure_files || [];
    const miss = want.filter(x => !imgs[x]);
    setRmsg(pr && miss.length ? `그림 파일이 모자랍니다: ${miss.join(', ')}` : '');
    loadBuildList(book); loadRuns(book);
  }, [loadBuildList, loadRuns]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loadAll은 응답을 받은 뒤에만 상태를 바꿈
  useEffect(() => { if (cur) loadAll(cur); }, [cur, loadAll]);

  const pkg = pkgRow?.package;
  const keyCss = keyBandCss(matchKeyChapters(pkg?.chapters || [], keys).hits);
  const keyPlain = pkg ? matchKeyChapters(pkg.chapters || [], keys) : null;
  const curBook = books.find(b => b.id === cur);
  const bookAccent: string = curBook?.cover?.accent || '';
  const want: string[] = pkg?.figure_files || [];
  const have = want.filter(f => images[f]);
  const ready = !!pkg && have.length >= want.length;
  // 도수: 책 정보의 값(bookInk, null = 미지정)과 조판 화면에서 고른 값(inkSel: '' = 원래 색, '1'·'2'·'4')
  const bookInk = inkOf(curBook?.pod);
  const bookInkSel = bookInk ? String(bookInk.inks) : '';
  const spotInk = inkOf({ inks: 2, spot: curBook?.pod?.spot });   // 책에 올바른 별색이 있으면 2도, 없으면 1도(downgraded)
  const has2 = spotInk?.inks === 2;
  const inkSel = inkPick && inkPick.book === cur ? inkPick.v : bookInkSel;
  const ink: Ink | null = inkSel === '1' ? (bookInk?.downgraded && bookInkSel === '1' ? bookInk : { inks: 1 })
    : inkSel === '2' ? (has2 ? spotInk : { inks: 1, downgraded: true })   // 별색 없으면 2도 option이 막혀 있음(방어용)
    : inkSel === '4' ? { inks: 4 } : null;
  const inkOn = ink && (ink.inks === 1 || ink.inks === 2) ? ink : null;   // 색을 바꿀 도수(1·2도). 4도·미지정은 applyInk를 부르지 않음
  // 미리보기를 그린 조건. 지금 조건과 다르면 그린 결과(쪽수·목차 쪽 번호)로 출력하지 않음
  const keyOf = (pn: Record<string, any>) => layoutKey({ tpl, size, theme, pins: pn, pkgVersion: pkgRow?.version ?? null, bookId: cur, ...(theme === 'essay' ? { accent: bookAccent } : {}), ...(keys.length ? { keys } : {}),
    ...(inkOn ? { inks: inkOn.inks, ...(inkOn.inks === 2 ? { spot: inkOn.spot?.hex.toLowerCase() } : {}) } : {}) });
  const curKey = keyOf(pins);
  const stale = !!rendered && rendered.key !== curKey;
  // 표지 펼침면 계산: 이 미리보기 조건으로 만든 인쇄용 출력의 총 쪽수가 있을 때만
  const coverCalc = (() => {
    const z = pkg?.sizes?.[size];
    if (!rendered?.totalPrint || stale || !z || !curBook) return null;
    const pod = { ...POD_DEFAULTS, ...(curBook.pod || {}) }, paper = Number(pod.paper_mm) || 0;
    const s = spineMm(rendered.totalPrint, paper), g = coverGeometry({ w: z.w, h: z.h }, s, Number(pod.bleed_mm) || 0);
    return { g, mono: !!inkOn, text: `총 ${rendered.totalPrint}쪽 × 종이 ${paper}mm ÷ 2 = 책등 ${s}mm, 표지 ${g.widthMm}×${g.heightMm}mm` };
  })();

  // ---------- 펼침면 미리보기 ----------
  // 첫 쪽(표지)은 오른쪽에 혼자, 이후 짝수 쪽 왼쪽·홀수 쪽 오른쪽. 오른쪽 쪽 끝 주황 띠 = 넘김, 빨간 테두리 = 문제 자리
  const applySpread = useCallback((ts: Turn[] | null, on: boolean) => {
    const fr = frRef.current, d = fr?.contentDocument;
    if (!fr || !d || !d.head || !d.querySelector('.pagedjs_page')) return;
    let s = d.getElementById('__spread') as HTMLStyleElement | null;
    if (!s) { s = d.createElement('style'); s.id = '__spread'; d.head.appendChild(s); }
    const W = 2 * (parseFloat(getComputedStyle(d.querySelector('.pagedjs_page')!).width) || 710) + 40;
    const z = on ? Math.min(1, (fr.clientWidth - 30) / W) : 1;
    const bad = (ts || []).map(x => `.pagedjs_page[data-page-number="${x.page}"]`).join(',');
    s.textContent = on
      ? `html,body{background:#5b6270!important}body{zoom:${z.toFixed(3)}}.pagedjs_pages{display:grid!important;grid-template-columns:repeat(2,max-content);justify-content:center;row-gap:12mm;padding:10mm 0}.pagedjs_page{margin:0!important;background:#fff;position:relative;box-shadow:0 2px 8px rgba(0,0,0,.35)!important}.pagedjs_first_page{grid-column:2}.pagedjs_right_page::after{content:'';position:absolute;right:0;bottom:0;width:3mm;height:22mm;background:#ff8a65}.pagedjs_page::before{content:attr(data-page-number);position:absolute;top:-6mm;left:0;right:0;text-align:center;color:#e3e6ec;font:9pt sans-serif}${bad ? bad + '{outline:3px solid #e53935;outline-offset:-3px}' : ''}`
      : (bad ? bad + '{outline:3px solid #e53935;outline-offset:-3px}' : '');
  }, []);
  useEffect(() => { applySpread(turns, spread); }, [turns, spread, applySpread]);

  function showTurns(ts: Turn[]) { setTurns(ts || []); }
  function gotoPage(page: number) {
    const fr = frRef.current; const p = fr?.contentDocument?.querySelector(`.pagedjs_page[data-page-number="${page}"]`);
    if (fr && p) { fr.scrollIntoView({ behavior: 'smooth', block: 'start' }); p.scrollIntoView({ block: 'center' }); }
  }

  // 결과 요약(그림 배치 결과 표의 머리 칩)
  function summarize(fn: Final[], pn = pins) {
    const sum: Record<string, number> = {};
    fn.forEach(f => { const k = f.same as string; sum[k] = (sum[k] || 0) + 1; });
    const big = fn.filter(f => (f.gap_before_mm ?? 0) > 40).length; if (big) sum['빈칸 40mm 넘음'] = big;
    const np = Object.keys(pn).length; if (np) sum['고정'] = np;
    return sum;
  }

  // ---------- 쪽 나누기 ----------
  const baseState = () => ({ order: Object.fromEntries(pkg.chapters.map((c: any) => [c.id, c.blocks.map((_: any, i: number) => i)])), sizeCls: {} });
  const chapterOf = (no: string) => pkg.chapters.find((c: any) => c.blocks.some((b: any) => b.fig === no));

  // 실제 그림으로 본문 미리보기를 그리고, 그때의 조건·쪽수·제목 쪽 번호·HTML을 기록(출력·목차가 씀)
  function recordBody(html: string, key: string, pages: number, d: Document | null | undefined) {
    setRendered({ key, pages, headings: d ? collectHeadings(d) : [], bodyHtml: html });
  }
  // 본문을 다시 그리기 직전: 진행 중인 그림 검사를 무효화(결과는 버림, 칸은 비움). 출력(e-book·표지·인쇄용)은 key가 같고
  // 그림 로드가 최상위 document에서 되므로(inkdom) 무효화하지 않음
  function dropRisks() { riskRef.current = null; setRisks(null); }
  // 본문을 그린 뒤(쪽 나누기 끝) 도수 1·2도면 색을 바꾸고 색 구분 의심 그림 검사를 시작. 4도·미지정은 아무것도 안 함
  function inkBody(key: string) {
    const d = frRef.current?.contentDocument;
    if (!inkOn || !d) { riskRef.current = null; setRisks(null); return; }
    applyInk(d, inkOn);
    const promise = figureRisks(d).catch(() => [] as FigureRisk[]);
    const job = { key, promise };
    riskRef.current = job; setRisks({ key, list: null });
    promise.then(list => { if (riskRef.current === job) setRisks({ key, list }); });
  }
  async function renderBody(html: string, key: string) {
    dropRisks();
    const m = await LayoutEngine.render(html, frRef.current);
    inkBody(key);
    recordBody(html, key, m.pages, frRef.current?.contentDocument);
    return m;
  }

  async function rerender(st: any, note?: string, pn?: Record<string, any>) {
    setRunning(true); setRmsg('다시 쪽을 나누는 중…');
    try {
      const m = await renderBody(decorate(LayoutEngine.buildHtml(pkg, opts(), st), { theme, accent: bookAccent, keys: keyCss }), pn ? keyOf(pn) : curKey);
      setFinal(LayoutEngine.evaluate(pkg, m)); showTurns(LayoutEngine.turnReport(m));
      setRmsg(`${m.pages}쪽` + (note ? ' · ' + note : ''));
    } catch (err: any) { setRmsg('쪽 나누기 실패: ' + err.message); }
    setRunning(false);
  }

  function markPinned(st: any, no: string) {
    const pn = { ...pins, [no]: LayoutEngine.pinOf(st, chapterOf(no), no) };
    setPins(pn); setPinsDirty(true); return pn;
  }

  async function move(no: string, d: number) {
    if (running || !pkg) return;
    const r = LayoutEngine.nudge(lastState || baseState(), chapterOf(no), no, d);
    setLastState(r.st); const pn = markPinned(r.st, no);
    await rerender(r.st, `그림 ${no}을 ${d < 0 ? '앞으로' : '뒤로'} 한 블록 옮겼습니다` + (r.crossed ? ` (제목(${r.crossed})을 넘었습니다. 다른 절로 들어가지 않았는지 확인하세요)` : ''), pn);
  }
  async function resize(no: string, v: string) {
    if (!pkg || running) return;
    const base = lastState || baseState();
    const st = { ...base, sizeCls: { ...base.sizeCls } };
    if (v) st.sizeCls[no] = v; else delete st.sizeCls[no];
    setLastState(st); const pn = markPinned(st, no);
    await rerender(st, `그림 ${no} 크기를 바꿨습니다`, pn);
  }
  function togglePin(no: string, on: boolean) {
    if (!pkg) return;
    let next: Record<string, any>;
    if (on) { const st = lastState || baseState(); if (!lastState) setLastState(st); next = { ...pins, [no]: LayoutEngine.pinOf(st, chapterOf(no), no) }; }
    else { next = { ...pins }; delete next[no]; }
    setPins(next); setPinsDirty(true); setPmsg2(`고정한 그림 ${Object.keys(next).length}개 (저장 전)`);
  }

  async function savePins() {
    const row = { book_id: cur, template: tpl, size, theme, memo: tpl === '학습서' ? 'outer' : 'none', pins, pins_package_version: pkgRow.version, updated_by: uid, updated_at: new Date().toISOString() };
    const { error } = await sb.from('book_layouts').upsert(row);
    setPmsg2(error ? '저장 실패: ' + error.message : `수동 배치를 저장했습니다: 고정 그림 ${Object.keys(pins).length}개 (패키지 v${pkgRow.version} 기준)`);
    if (!error) setPinsDirty(false);
  }
  function clearPins() { setPins({}); setPinsDirty(true); setPmsg2('고정을 모두 풀었습니다 (저장 전). 다음 자동 계산은 모든 그림을 다시 찾습니다.'); }

  async function run() {
    if (running) return; setRunning(true); const key = keyOf(pins);
    const nfig = pkg.chapters.reduce((s: number, c: any) => s + c.blocks.filter((b: any) => b.fig).length, 0), t0 = Date.now(); const done = new Set<string>();
    try {
      dropRisks();
      const r = await LayoutEngine.optimize(themePkg(pkg, theme, bookAccent, keyCss), opts(), frRef.current, (p: any) => {
        done.add(p.figure); setBar(Math.min(100, Math.round(done.size / nfig * 100)));
        setRmsg(`그림 ${p.figure} 배치 시험 중 · 쪽 나누기 ${p.trials}회 · ${Math.round((Date.now() - t0) / 1000)}초`);
      }, pins);
      const secs = Math.round((Date.now() - t0) / 1000); setBar(100);
      setLastState(r.state); setFinal(r.final); setReport(r.report);
      const sum: Record<string, number> = summarize(r.final);
      sum['넘김 문제'] = r.turns.filter((x: Turn) => x.turn).length; sum['펼침면 안 끊김'] = r.turns.filter((x: Turn) => !x.turn).length; if (r.track?.length) sum['줄 조정 문단'] = r.track.length;
      setRmsg(`완료: ${r.pages}쪽 · 쪽 나누기 ${r.trials}회 · ${secs}초. 실제 그림으로 미리보기를 만드는 중…`);
      const html = decorate(LayoutEngine.buildHtml(pkg, opts(), r.state), { theme, accent: bookAccent, keys: keyCss });
      const mr = await LayoutEngine.render(html, frRef.current); inkBody(key); recordBody(html, key, mr.pages, frRef.current?.contentDocument);   // 측정은 빈 그림으로 했으니 실제 그림으로 다시 그림(도수는 이 최종 그림에만)
      showTurns(LayoutEngine.turnReport(mr));
      setRmsg(`완료: ${r.pages}쪽 · 쪽 나누기 ${r.trials}회 · ${secs}초. 미리보기에 최종 배치가 나와 있습니다.`);
      await sb.from('layout_runs').insert({ book_id: cur, package_version: pkgRow.version, settings: { template: tpl, size, theme }, pages: r.pages, trials: r.trials, seconds: secs, summary: sum, figures: r.final.map((f: Final) => ({ ...f, ...(r.report.find((x: any) => x.figure === f.figure) || {}) })), state: { ...r.state, turns: r.turns }, engine: 'layoutengine ' + LayoutEngine.version + ' / pagedjs 0.4.3', run_by: uid });
      if (cur) await loadRuns(cur);
    } catch (e: any) { setRmsg('계산하지 못했습니다: ' + e.message); }
    setRunning(false);
  }

  async function preview() {
    setRmsg('쪽 나누는 중…');
    let st = lastState;
    if (!st && Object.keys(pins).length) {
      st = baseState();
      for (const [no, pin] of Object.entries(pins)) { const ch = chapterOf(no); if (!ch) continue; st.order[ch.id] = LayoutEngine.applyPin(st.order[ch.id], ch, no, pin); if (pin.size) st.sizeCls[no] = pin.size; }
      setLastState(st);
    }
    try {
      const m = await renderBody(decorate(LayoutEngine.buildHtml(pkg, opts(), st || {}), { theme, accent: bookAccent, keys: keyCss }), curKey);
      const fn = pkg.chapters.flatMap((c: any) => c.blocks.filter((b: any) => b.fig).map((b: any) => ({ figure: b.fig, ...LayoutEngine.scoreFig(b.fig, m)[1] })));
      setFinal(fn); setReport([]); showTurns(LayoutEngine.turnReport(m));
      setRmsg(`${m.pages}쪽 (${st ? '계산·고정한 배치' : '기본 배치: 그림은 첫 인용 문단 뒤'})`); setOmsg('');
    } catch (e: any) { setRmsg('미리보기 실패: ' + e.message); }
  }

  // 인쇄할 때는 펼침면 모양을 잠시 뺌
  function print() {
    const fr = frRef.current; const s = fr?.contentDocument?.getElementById('__spread'); const keep = s?.textContent;
    if (s) s.textContent = ''; fr?.contentWindow?.print(); if (s) s.textContent = keep ?? '';
  }

  // ---------- 출력: 마지막 본문 미리보기(rendered)에 앞부분을 붙여 그림 → 인쇄 창 ----------
  // 출력 문서를 그리고, 쪽 나누기 뒤에만 먹는 규칙(쪽 번호·빈 쪽 머리 칸)을 #__outpost로 넣음.
  // inkMode(인쇄용 POD 본문의 1·2도만, e-book은 null)가 있으면 그 뒤 색을 바꾸고 도수 밖 색 목록을 돌려줌
  async function renderOutput(html: string, fr: HTMLIFrameElement, inkMode: Ink | null) {
    const m = await LayoutEngine.render(html, fr);
    const d = fr.contentDocument;
    if (d?.head) {
      let s = d.getElementById('__outpost') as HTMLStyleElement | null;
      if (!s) { s = d.createElement('style'); s.id = '__outpost'; d.head.appendChild(s); }
      s.textContent = OUTPUT_POST_CSS;
    }
    const inkRes: InkResult | null = inkMode && d ? applyInk(d, inkMode) : null;
    return { m, inkRes };
  }
  // 인쇄용 출력 메시지의 도수 검사 문장
  function inkReport(r: InkResult, list: FigureRisk[] | null) {
    const n = r.residual.length;
    const head = n ? `도수 밖 색 ${n >= 50 ? '50곳 이상' : n + '곳'}(${r.residual.slice(0, 5).map(x => `${x.what} ${x.value.length > 40 ? x.value.slice(0, 40) + '…' : x.value}`).join(', ')}${n > 5 ? ' 등' : ''})` : '도수 검사: 이상 없음';
    const sus = (list || []).filter(x => x.status === 'suspect').length, unr = (list || []).filter(x => x.status === 'unreadable').length;
    return ` ${head}.` + (list ? ` 색 구분 의심 그림 ${sus}개` + (unr ? `, 확인 못 한 그림 ${unr}개` : '') + '.' : '');
  }
  // 앞표지 그림(책 정보에서 올린 것): 출력할 때만 서명 주소를 받음
  async function frontImageUrl(): Promise<string> {
    const path = curBook?.cover?.front_image_path;
    if (!path) return '';
    const { data, error } = await sb.storage.from('figure-images').createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) throw new Error('앞표지 그림 주소를 받지 못했습니다' + (error ? ': ' + error.message : ''));
    return data.signedUrl;
  }
  async function makeOutput() {
    const fr = frRef.current;
    if (!rendered || stale || running || !fr || !curBook) return;
    const pod = { ...POD_DEFAULTS, ...(curBook.pod || {}) };
    const book: BookInfo = { title: curBook.title, subtitle: curBook.cover?.subtitle || '', author_line: curBook.author_line || '', imprint: pkg?.imprint || '', isbn: curBook.isbn || '', colophon: curBook.colophon || {}, lang: (curBook.language || pkg?.lang) === 'en' ? 'en' : 'ko' };
    const z = pkg?.sizes?.[size];
    if (!z) { setOmsg(`판형(${size}) 크기를 패키지에서 찾지 못했습니다.`); return; }
    if (outMode === 'cover' && !coverCalc) { setOmsg(COVER_NEED); return; }
    const o = { book, headings: rendered.headings, sizeMm: { w: z.w, h: z.h }, bleedMm: Number(pod.bleed_mm) || 0 };
    const coverInfo = async (): Promise<CoverInfo> => ({ ...book, back_text: curBook.cover?.back_text || '', accent: curBook.cover?.accent || '', imageUrl: await frontImageUrl() });
    setRunning(true); setOmsg('출력 문서를 그리는 중…');
    try {
      if (outMode === 'cover') {
        const ci = coverCalc as NonNullable<typeof coverCalc>;
        const { html, spineText } = buildCoverHtml(await coverInfo(), ci.g, pkg?.font_link || '');
        const m = await LayoutEngine.render(html, fr);
        setOmsg(`표지 펼침면: ${ci.text}.` + (m.pages === 1 ? '' : ` — 표지가 ${m.pages}쪽으로 나뉘었습니다(1쪽이어야 함). 확인해 주세요.`) +
          (spineText ? '' : ` ${SPINE_NOTE}.`) + (ci.mono ? ` ${MONO_NOTE}.` : '') +
          ` 바코드는 넣지 않았습니다(인쇄소·ISBN 기관 바코드 사용). 인쇄 창에서 'PDF로 저장'을 고르세요(용지 크기는 표지 크기 그대로). ${OUT_BACK}`);
      } else if (outMode === 'ebook') {
        const { m } = await renderOutput(buildOutputHtml(rendered.bodyHtml, { ...o, mode: 'ebook', padBlank: 0, ebookCover: ebookCoverHtml(await coverInfo()) }), fr, null);
        setOmsg(`PDF e-book: 표지·앞부분 ${countFrontPages(fr.contentDocument!)}쪽 + 본문 ${rendered.pages}쪽 = 총 ${m.pages}쪽 (재단선 없음). 인쇄 창에서 'PDF로 저장'을 고르세요. ${OUT_BACK}`);
      } else {
        // 미리보기의 그림 검사가 아직 돌고 있으면 끝날 때까지 기다림(출력이 iframe 문서를 바꾸기 전에)
        const rk = inkOn && riskRef.current?.key === rendered.key ? riskRef.current : null;
        if (rk) setOmsg('그림 색 검사를 마치는 중…');
        let riskList = rk ? await rk.promise : null;
        if (rk) setOmsg('출력 문서를 그리는 중…');
        let r = await renderOutput(buildOutputHtml(rendered.bodyHtml, { ...o, mode: 'print', padBlank: 0 }), fr, inkOn);
        const unit = Number(pod.pad_unit) || 2, k = padPages(r.m.pages, unit);
        if (k) r = await renderOutput(buildOutputHtml(rendered.bodyHtml, { ...o, mode: 'print', padBlank: k }), fr, inkOn);
        const m = r.m;
        const s = printSummary({ total: m.pages, front: countFrontPages(fr.contentDocument!), pad: k, bodyPreview: rendered.pages, unit });
        if (r.inkRes && !riskList) riskList = await figureRisks(fr.contentDocument!).catch(() => null);
        setRendered(rr => rr && { ...rr, totalPrint: s.total });
        setOmsg(`인쇄용(POD): ${s.text}` + (s.ok ? '' : ` — 본문 쪽수가 미리보기(${rendered.pages}쪽)와 다릅니다. 확인해 주세요.`) + (r.inkRes ? inkReport(r.inkRes, riskList) : '') + ` 인쇄 창에서 'PDF로 저장'을 고르세요(재단 여백 ${o.bleedMm}mm·재단선 포함). ${OUT_BACK}`);
      }
      print();
    } catch (e: any) { setOmsg('출력하지 못했습니다: ' + e.message); }
    setRunning(false);
  }

  // ---------- EPUB 전자책(서점용): 패키지만 있으면 됨(미리보기 필요 없음) ----------
  async function makeEpub() {
    if (!pkg || !curBook || running || !cur) return;
    const book: BookInfo = { title: curBook.title, subtitle: curBook.cover?.subtitle || '', author_line: curBook.author_line || '', imprint: pkg?.imprint || '', isbn: curBook.isbn || '', colophon: curBook.colophon || {}, lang: (curBook.language || pkg?.lang) === 'en' ? 'en' : 'ko' };
    setRunning(true); setEpubChecks(null);
    try {
      // 그림: 원래 이름 → 저장소 경로(수정본이 원본을 덮음, 불러오기와 같은 규칙) → 서명 주소 → 바이트
      // figure_files·data-file 모두 HTML 이스케이프돼 있어 풀어서 씀(buildEpub과 같은 규칙)
      const names: string[] = [...new Set<string>([...(pkg.figure_files || []).map((f: string) => unesc(f)), ...(pkg.chapters || []).flatMap((c: any) => c.blocks).flatMap((b: any) => [...String(b.html).matchAll(/data-file="([^"]+)"/g)].map(m => unesc(m[1])))])];
      const pathOf = new Map<string, string>();
      if (names.length && figs.length) {
        const { data, error } = await sb.from('figure_images').select('filename,variant,storage_path').in('figure_id', figs.map(x => x.id));
        if (error) throw new Error('그림 목록을 불러오지 못했습니다(' + error.message + ')');
        (data || []).sort((a: any, b: any) => (a.variant === '수정본' ? 1 : 0) - (b.variant === '수정본' ? 1 : 0)).forEach((r: any) => pathOf.set(r.filename, r.storage_path));
      }
      const images = new Map<string, Uint8Array>(), missing: string[] = [];
      const todo = names.filter(n => pathOf.has(n));
      missing.push(...names.filter(n => !pathOf.has(n)));
      setOmsg(`그림 받는 중… (0/${names.length})`);
      const { data: urls } = todo.length ? await sb.storage.from('figure-images').createSignedUrls(todo.map(n => pathOf.get(n)!), 3600) : { data: [] as any[] };
      let done = 0, next = 0;
      const worker = async () => {
        while (next < todo.length) {
          const i = next++, url = urls?.[i]?.signedUrl;
          try {
            if (!url) throw new Error('no url');
            const r = await fetch(url);
            if (!r.ok) throw new Error(String(r.status));
            images.set(todo[i], new Uint8Array(await r.arrayBuffer()));
          } catch { missing.push(todo[i]); }
          setOmsg(`그림 받는 중… (${++done + names.length - todo.length}/${names.length})`);
        }
      };
      await Promise.all([0, 1, 2, 3].map(worker));

      setOmsg('표지 그리는 중…');
      let imageUrl = '', urlFailed = false;
      try { imageUrl = await frontImageUrl(); } catch { urlFailed = true; }
      const cover = await drawCover({ ...book, back_text: curBook.cover?.back_text || '', accent: curBook.cover?.accent || '', imageUrl });

      const files = await buildEpub({
        book, bookId: cur, chapters: pkg.chapters || [], css: themePkg(pkg, theme, bookAccent, keyCss).css, theme,
        keyHits: matchKeyChapters(pkg.chapters || [], keys).hits, figureFiles: pkg.figure_files || [],
        cover: cover.bytes, modified: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), toXhtml,
      }, images);
      const items = checkEpub(files, { missingImages: missing, isXml });
      const bytes = await zipEpub(files);
      download(bytes, `${String(curBook.title || 'book').replace(/[\\/:*?"<>|]/g, '_')}.epub`);   // 파일 이름에 못 쓰는 글자는 _
      setEpubChecks({ book: cur, items });
      const errs = items.filter(i => !i.ok && i.level === 'error').length;
      const mb = (bytes.length / 1048576).toFixed(1);
      setOmsg((cover.imageFailed || urlFailed ? '표지 그림을 불러오지 못해 글자만 있는 표지로 만들었습니다. ' : '') + (errs
        ? `EPUB을 내려받았습니다(크기 ${mb} MB). 자체 점검 오류 ${errs}개를 먼저 고친 뒤 서점에 보내세요.`
        : `EPUB을 내려받았습니다(크기 ${mb} MB). 서점에 보내기 전에 EPUBCheck 검사를 하세요.`));
    } catch (e: any) { setOmsg('EPUB을 만들지 못했습니다: ' + e.message); }
    setRunning(false);
  }

  // 책 종류 기본값으로 되돌리기: 값만 바꿈(저장은 '설정 저장')
  function resetToKind() {
    const d = defaultsFor(curBook?.book_kind);
    setTpl(d.template); setSize(d.size); setTheme(d.theme);
    setRmsg(`${KIND_NAME[curBook?.book_kind || ''] || '전문서'} 기본값(${d.template} · ${pkg?.sizes?.[d.size]?.label || d.size} · ${THEME_NAME[d.theme]})으로 바꿨습니다. 남기려면 '설정 저장'을 누르세요.`);
  }

  async function saveSettings() {
    const row = { book_id: cur, template: tpl, size, theme, memo: tpl === '학습서' ? 'outer' : 'none', ...(hasKeyCol || keys.length ? { key_chapters: keys } : {}), updated_by: uid, updated_at: new Date().toISOString() };
    const { error } = await sb.from('book_layouts').upsert(row);
    setRmsg(error ? (/key_chapters/.test(error.message) ? '중요 장 설정을 저장하려면 DB에 key_chapters 열이 필요합니다(관리자에게 요청).' : '저장 실패: ' + error.message) : '설정을 저장했습니다.');
  }

  // ---------- 올리기 ----------
  async function uploadPackage(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f || !cur) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.format !== 'ebook-layout-package/1' || !Array.isArray(j.chapters)) throw new Error('조판 원고 패키지 형식이 아닙니다');
      const b = books.find(x => x.id === cur)!; if (j.book_title !== b.title) throw new Error(`파일의 책(${j.book_title})이 선택한 책(${b.title})과 다릅니다`);
      const { error } = await sb.from('layout_packages').upsert({ book_id: cur, package: j, version: (pkgRow?.version || 0) + 1, uploaded_by: uid, uploaded_at: new Date().toISOString() });
      if (error) throw error;
      await loadAll(cur);
      setPmsg({ text: `패키지를 올렸습니다: 블록 ${j.chapters.reduce((s: number, c: any) => s + c.blocks.length, 0)}개` });
    } catch (err: any) { setPmsg({ text: '올리지 못했습니다: ' + err.message, bad: true }); }
    e.target.value = '';
  }

  async function uploadFixed(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files || [])]; if (!cur) return; let ok = 0; const miss: string[] = [];
    for (const [i, f] of files.entries()) {
      setPmsg({ text: `수정본 올리는 중 ${i + 1}/${files.length}` });
      const t = figs.find(x => (x.source_files || []).includes(f.name)); if (!t) { miss.push(f.name); continue; }
      const bmp = await createImageBitmap(f); const w = bmp.width, h = bmp.height; bmp.close();
      const path = `${cur}/${t.id}/fixed/${f.name.replace(/[^\w.-]/g, '_')}`;
      const r = await sb.storage.from('figure-images').upload(path, f, { upsert: true, contentType: f.type || 'image/png' }); if (r.error) { miss.push(f.name); continue; }
      const r2 = await sb.from('figure_images').upsert({ figure_id: t.id, filename: f.name, variant: '수정본', storage_path: path, natural_w: w, natural_h: h, bytes: f.size, uploaded_by: uid, uploaded_at: new Date().toISOString() }, { onConflict: 'figure_id,filename,variant' });
      if (r2.error) { miss.push(f.name); continue; } ok++;
    }
    e.target.value = ''; await loadAll(cur);
    setPmsg({ text: `수정본 ${ok}개를 올렸습니다.` + (miss.length ? ` 연결하지 못한 파일: ${miss.join(', ')}` : ''), bad: miss.length > 0 });
  }

  // ---------- 구조화 원고로 패키지 만들기 ----------
  async function buildPackage() {
    if (!buildMs || !cur) return;
    const pick = buildMs.filter(m => buildPick[m.id]); if (!pick.length) return;
    setPbmsg('만드는 중…');
    try {
      const { data: tplPkg } = await sb.from('layout_packages').select('package').limit(1).maybeSingle();
      if (!tplPkg) throw new Error('기본 디자인을 가져올 패키지가 없습니다');
      const src: SrcMs[] = [];
      for (const m of pick) {
        const { data: bl } = await sb.from('structured_blocks').select('seq,type,text,meta').eq('manuscript_id', m.id).order('seq');
        src.push({ filename: m.filename, blocks: bl || [] });
      }
      const chapters = toChapters(src);
      const [{ data: fg }, { data: vids }] = await Promise.all([
        sb.from('figures').select('no,caption,source_files,box_text').eq('book_id', cur),
        sb.from('videos').select('code,section,label,title,description,duration_sec').eq('book_id', cur),
      ]);
      const b = books.find(x => x.id === cur);
      // QR 이미지는 기존 사이트(GitHub Pages)의 qr/ 폴더에 있음
      const p = PkgBuild.build({ template: tplPkg.package, book: b, lang: plang, chapters, figures: fg || [], videos: vids || [], qrBase: `${LEGACY}qr/`, layout: { memo: tpl === '학습서' ? 'outer' : 'none', size } });
      const nBlocks = p.chapters.reduce((s: number, c: any) => s + c.blocks.length, 0), nFig = p.chapters.reduce((s: number, c: any) => s + c.blocks.filter((x: any) => x.fig).length, 0);
      const { error } = await sb.from('layout_packages').upsert({ book_id: cur, package: p, version: (pkgRow?.version || 0) + 1, uploaded_by: uid, uploaded_at: new Date().toISOString() });
      if (error) throw error;
      await loadAll(cur);
      const nPart = chapters.filter(c => c.kind === 'part').length;
      setPbmsg(`만들었습니다: 장 ${p.chapters.length}개(부 ${nPart}개) · 블록 ${nBlocks}개 · 이미지 그림 ${nFig}개 · 그림 파일 ${p.figure_files.length}개${(p.untitled_chapters || []).length ? ` · 장 제목이 원고에 없어 번호만 넣은 장: ${p.untitled_chapters.join(', ')}` : ''}${(p.uneven_tables || []).length ? ` · 칸 수가 맞지 않는 표 ${p.uneven_tables.length}개: ${p.uneven_tables.join(', ')} (칸이 밀릴 수 있음 — 원고 구조 확인에서 다시 변환하면 합친 칸을 읽습니다)` : ''}${(p.unplaced_figures || []).length ? ` · 자리를 못 찾은 그림 ${p.unplaced_figures.length}개: ${p.unplaced_figures.join(', ')}` : ''}${(p.empty_front_figures || []).length ? ` · 그림 파일이 없어 뺀 앞부분 그림 ${p.empty_front_figures.length}개: ${p.empty_front_figures.join(', ')}` : ''}. 그림 파일이 모자라면 '그림 원본 검수'에서 원본을 올리세요.`);
    } catch (e: any) { setPbmsg('만들지 못했습니다: ' + (e.message || e)); }
  }

  // ---------- 화면 ----------
  const rep = Object.fromEntries((report || []).map(r => [r.figure, r]));
  const sc = (no: string) => (lastState?.sizeCls || {})[no] || '';
  const sum = final ? summarize(final) : null;
  const tTurn = (turns || []).filter(x => x.turn), tIn = (turns || []).filter(x => !x.turn);
  const nBlocks = pkg ? pkg.chapters.reduce((s: number, c: any) => s + c.blocks.length, 0) : 0;

  return (
    <main>
      <div>
        <h1>학습서 조판</h1>
        <p className="muted" style={{ margin: 0 }}>브라우저 안에서 실제 쪽을 나눠 보고(Paged.js), 그림이 <b>처음 인용한 문단과 같은 쪽</b>(안 되면 같은 펼침면)에 오도록 그림 자리와 크기를 정합니다. 학습서 템플릿은 펼침면 <b>바깥쪽에 메모 칸</b>(왼쪽 쪽=왼쪽, 오른쪽 쪽=오른쪽)을 둡니다. 결과는 브라우저 인쇄로 PDF 저장할 수 있습니다.</p>
      </div>
      <div className="row" role="tablist" aria-label="책 선택">
        {books.map(b => (
          <button key={b.id} role="tab" type="button" className={'btn' + (b.id === cur ? '' : ' ghost')} aria-selected={b.id === cur} onClick={() => { if (!running) setCur(b.id); }}>{b.title}</button>
        ))}
      </div>

      <div className={css.grid2}>
        <section className="card" aria-labelledby="p-h">
          <h2 id="p-h">원고와 그림</h2>
          <div className="note">
            {pkg ? `패키지 v${pkgRow.version} · ${fmt(pkgRow.uploaded_at)} · ${pkg.chapters.filter((c: any) => c.kind !== 'front').map((c: any) => c.kind === 'part' ? (c.chap_label ? c.chap_label + ' ' : '') + c.title : c.chap_label ? c.chap_label + ' ' + c.title : c.kind !== undefined ? c.title : c.title === c.num + '장' ? c.title : c.num + '장 ' + c.title).join(', ')} · 블록 ${nBlocks}개 · 그림 파일 ${have.length}/${want.length} (수정본 ${have.filter(f => images[f].variant === '수정본').length}, 원본 ${have.filter(f => images[f].variant === '원본').length})`
              : pkgRow === null && cur ? <>이 책은 조판 원고 패키지가 없습니다. 관리자가 <code>플랫폼도구/layout_package.py</code>로 만든 파일을 올려야 합니다.</> : ''}
          </div>
          <details>
            <summary className="note"><b>구조화 원고로 패키지 만들기</b> (원고 입력·구조 확인을 마친 원고 + 그림 대장 + 영상 QR)</summary>
            <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
              <div className="note">
                {!buildMs ? '원고를 불러오는 중…'
                  : !buildMs.length ? '구조화된 원고가 없습니다. ① 원고 입력 → 구조 확인(또는 변환 확인)을 먼저 하세요.'
                  : <>
                    {buildMs.map((m, i) => (
                      <label key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input type="checkbox" checked={!!buildPick[m.id]} onChange={e => setBuildPick(p => ({ ...p, [m.id]: e.target.checked }))} />
                        <span>{i + 1}. {m.filename}</span> <span className="pill">{m.n}블록</span>
                        <span className={'pill ' + (m.convert_status === '확인 완료' ? 'ok' : 'warn')}>{m.convert_status}</span>
                      </label>
                    ))}
                    <span className="note">파일 이름 순서가 장(섹션) 순서입니다. 확인 완료가 아닌 원고도 넣을 수 있지만, 추정한 제목이 틀렸을 수 있습니다.</span>
                  </>}
              </div>
              <div className="row">
                <label className="note" htmlFor="plang">언어</label>
                <select id="plang" value={plang} onChange={e => setPlang(e.target.value)}><option value="en">영어</option><option value="ko">한국어</option></select>
                <button className="btn" type="button" disabled={!buildMs?.length} onClick={buildPackage}>패키지 만들기</button>
              </div>
              <div className="note">{pbmsg}</div>
            </div>
          </details>
          {isAdmin && <div className="row"><label className="note" htmlFor="pf">조판 원고 패키지(.json) 올리기</label><input type="file" id="pf" accept=".json,application/json" onChange={uploadPackage} /></div>}
          <div className="row"><label className="note" htmlFor="ff">수정본 그림 올리기(여러 개 · 파일 이름으로 연결)</label><input type="file" id="ff" accept="image/*" multiple onChange={uploadFixed} /></div>
          {pmsg && <div className={'msg' + (pmsg.bad ? ' bad' : '')}>{pmsg.text}</div>}
        </section>

        <section className="card" aria-labelledby="s-h">
          <h2 id="s-h">조판 설정</h2>
          {curBook && (
            <div className="row">
              <span className="note">책 종류: {curBook.book_kind ? KIND_NAME[curBook.book_kind] || curBook.book_kind : '미지정(전문서 기본값)'} · 분야: {curBook.subject_field ? fields[curBook.subject_field] || curBook.subject_field : '미지정'} (책 정보에서 바꿈)</span>
              <button className="btn ghost" type="button" disabled={running} onClick={resetToKind}>종류 기본값으로 되돌리기</button>
            </div>
          )}
          <div className="form">
            <label htmlFor="tpl">템플릿</label>
            <select id="tpl" value={tpl} onChange={e => setTpl(e.target.value)}><option value="학습서">학습서 (바깥쪽 메모 칸)</option><option value="일반">일반</option></select>
            <label htmlFor="size">판형</label>
            <select id="size" value={size} onChange={e => setSize(e.target.value)}>
              {pkg ? Object.entries(pkg.sizes).map(([k, v]: [string, any]) => <option key={k} value={k}>{v.label}</option>) : <option value="b5">4×6배판</option>}
            </select>
            <label htmlFor="theme">디자인</label>
            <select id="theme" value={theme} onChange={e => setTheme(e.target.value)}><option value="medical">메디컬</option><option value="classic">클래식</option><option value="modern">모던</option><option value="health">건강실용서</option><option value="essay">에세이</option></select>
            <label htmlFor="inks">도수</label>
            <span className="row" style={{ gap: 8 }}>
              <select id="inks" value={inkSel} onChange={e => setInkPick({ book: cur, v: e.target.value })}>
                {!bookInk && <option value="">원래 색(도수 미지정)</option>}
                <option value="1">1도</option>
                <option value="2" disabled={!has2}>{has2 ? `2도 (별색 ${spotInk?.spot?.name || spotInk?.spot?.hex})` : '2도 (책 정보에 별색 없음)'}</option>
                <option value="4">4도</option>
              </select>
              {inkSel !== bookInkSel && <span className="pill warn">{INK_DIFF_NOTE}</span>}
              <span className="note">미리보기·출력에만 씀. 저장은 책 정보에서</span>
            </span>
            <label>그림 규칙</label><span className="note">같은 쪽 우선 → 같은 펼침면. 자리 ±4블록, 크기는 조금만 줄임(학습서 95·78mm, 일반 92·84mm), 절 제목은 넘지 않음</span>
            <label>넘김 자리</label><span className="note"><b>쪽 넘김(오른쪽 쪽 끝)을 그림 같은 쪽보다 앞세움</b>: 쪽 아래 소제목, 갈라진 상자·표·목록, 한 줄만 남은 문단, 끊긴 문장을 줄이도록 그림 자리·크기를 고름. 그림은 같은 펼침면까지만 양보</span>
          </div>
          <fieldset>
            <legend>중요 장(가장자리 색띠)</legend>
            {!pkg ? <span className="note">패키지를 만든 뒤 고를 수 있습니다.</span> : <>
              {(pkg.chapters || []).filter((c: any, i: number, a: any[]) => c.kind !== 'part' && (c.title || '').trim() && a.findIndex((d: any) => d.kind !== 'part' && (d.title || '').trim() === c.title.trim()) === i).map((c: any) => {
                const t = c.title.trim(), k = keys.find(x => x.title.trim() === t);
                return (
                  <div className="row" key={c.id}>
                    <label><input type="checkbox" checked={!!k} onChange={e => setKeys(e.target.checked ? [...keys, { title: t, band: t }] : keys.filter(x => x.title.trim() !== t))} /> {t}</label>
                    {k && <><label className="note" htmlFor={'kb-' + c.id}>띠 글자</label>
                      <input id={'kb-' + c.id} type="text" value={k.band} onChange={e => setKeys(keys.map(x => x === k ? { ...x, band: e.target.value } : x))} /></>}
                  </div>
                );
              })}
              {keyPlain && keyPlain.missing.length > 0 && <span className="note">못 찾음: {keyPlain.missing.join(', ')}</span>}
              <span className="note">고른 장의 모든 쪽 바깥 가장자리에 연한 색띠와 세로 글자가 들어갑니다. '설정 저장'을 눌러야 남습니다.</span>
            </>}
          </fieldset>
          <div className="row">
            <button className="btn ghost" type="button" disabled={running} onClick={saveSettings}>설정 저장</button>
            <button className="btn" type="button" disabled={!ready || running} onClick={run}>그림 배치 계산</button>
            <button className="btn ghost" type="button" disabled={!ready || running} onClick={preview}>현재 배치로 미리보기</button>
          </div>
          <div className="row">
            <label className="note" htmlFor="out">출력</label>
            <select id="out" value={outMode} onChange={e => setOutMode(e.target.value as OutputKind)}>
              <option value="print">인쇄용 POD 본문 PDF</option>
              <option value="ebook">PDF e-book</option>
              <option value="cover">표지 펼침면</option>
              <option value="epub">EPUB 전자책(서점용)</option>
            </select>
            {outMode === 'epub'
              ? <button className="btn" type="button" disabled={!(!!pkg && !!curBook && !running)} onClick={makeEpub}>EPUB 만들기</button>
              : <button className="btn" type="button" disabled={!rendered || stale || running || (outMode === 'cover' && !coverCalc)} onClick={makeOutput}>출력 만들기</button>}
            {!rendered && outMode !== 'epub' && <span className="note">먼저 미리보기를 그려 주세요(그림 배치 계산 또는 현재 배치로 미리보기).</span>}
            {rendered && !stale && outMode === 'cover' && !coverCalc && <span className="note">{COVER_NEED}</span>}
          </div>
          {outMode === 'cover' && coverCalc && (
            <div className="note">
              {coverCalc.text}
              {coverCalc.g.spineMm < 6 && <><br />{SPINE_NOTE}</>}
              {coverCalc.mono && <><br />{MONO_NOTE}</>}
            </div>
          )}
          {outMode === 'epub' && epubChecks && epubChecks.book === cur && (
            <div className="tbl">
              <table>
                <thead><tr><th>항목</th><th>결과</th><th>자세히</th></tr></thead>
                <tbody>
                  {epubChecks.items.map((it, i) => (
                    <tr key={i}>
                      <td>{it.name}</td>
                      <td><span className={'pill ' + (it.ok ? 'ok' : it.level === 'error' ? 'bad' : 'warn')} style={!it.ok && it.level === 'error' ? { color: '#c00' } : undefined}>{it.ok ? '통과' : it.level === 'error' ? '오류' : '경고'}</span></td>
                      <td style={!it.ok && it.level === 'error' ? { color: '#c00' } : undefined}>{it.detail || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {outMode !== 'cover' && outMode !== 'epub' && inkOn && (
            <div className="note">
              {inkOn.inks === 2 ? INK2_NOTE + (inkOn.spot?.name || inkOn.spot?.hex) : INK1_NOTE}
              {inkOn.downgraded && <> · {INK_DOWN_NOTE}</>}
              {outMode === 'ebook' && <> · PDF e-book은 원래 색으로 나옵니다</>}
            </div>
          )}
          {inkOn && risks && risks.key === curKey && (
            <div className="note" aria-live="polite">
              <b>색 구분 의심 그림</b>
              {!risks.list ? ' — 그림 색을 검사하는 중…'
                : !risks.list.some(x => x.status !== 'ok') ? ' — 없습니다.'
                : <>
                  {' '}— 흑백으로 바꾸면 구분이 사라질 수 있음. 흑백 수정본을 확인하세요.
                  <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                    {risks.list.filter(x => x.status !== 'ok').map(x => (
                      <li key={x.no} style={{ opacity: riskOk[x.no] ? 0.45 : 1 }}>
                        <label><input type="checkbox" checked={!!riskOk[x.no]} onChange={e => setRiskOk(p => ({ ...p, [x.no]: e.target.checked }))} /> 확인함</label>
                        {' '}그림 {x.no} <span className={'pill ' + (x.status === 'suspect' ? 'warn' : '')}>{x.status === 'suspect' ? '의심' : '확인 못 함'}</span> {x.caption}
                      </li>
                    ))}
                  </ul>
                </>}
            </div>
          )}
          {stale && <div className="msg bad">설정이 바뀌었습니다. 미리보기를 다시 그려 주세요</div>}
          {omsg && <div className="note" aria-live="polite">{omsg}</div>}
          <div className={css.prog} aria-hidden="true"><i style={{ width: bar + '%' }} /></div>
          <div className="note" aria-live="polite">{rmsg}</div>
        </section>
      </div>

      <section className="card" aria-labelledby="r-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="r-h">그림 배치 결과</h2>
          <div className="row">{sum && Object.entries(sum).map(([k, v]) => <span key={k} className={'pill ' + (CLS[k] ?? '')}>{k} {v}</span>)}</div>
        </div>
        <div className="tbl">
          <table>
            <thead><tr><th>그림</th><th>결과</th><th>그림 쪽</th><th>인용 쪽</th><th>자리 이동</th><th>크기</th><th>앞쪽 아래 빈칸</th><th>수동 조정</th></tr></thead>
            <tbody>
              {!final ? <tr><td colSpan={8} className="note">아직 계산하지 않았습니다.</td></tr>
                : final.map(f => {
                  const r = rep[f.figure] || {}, pin = pins[f.figure];
                  return (
                    <tr key={f.figure}>
                      <td>그림 {f.figure}{pin && <> <span className="pill">고정</span></>}</td>
                      <td><span className={'pill ' + (CLS[f.same as string] ?? '')}>{f.same || '-'}</span></td>
                      <td>{f.fig_page ?? '-'}</td><td>{f.cite_page ?? '-'}</td>
                      <td>{pin ? '편집자' : r.shift ? (r.shift > 0 ? '+' : '') + r.shift + '블록' : '-'}</td>
                      <td>{SZ[sc(f.figure)]}</td>
                      <td>{f.gap_before_mm != null ? (f.gap_before_mm > 40 ? <span className="pill warn" title="앞쪽 아래가 크게 비었습니다">{f.gap_before_mm}mm</span> : f.gap_before_mm + 'mm') : '-'}</td>
                      <td>
                        <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                          <button type="button" className="btn ghost" aria-label={`그림 ${f.figure} 앞으로`} onClick={() => move(f.figure, -1)}>▲</button>
                          <button type="button" className="btn ghost" aria-label={`그림 ${f.figure} 뒤로`} onClick={() => move(f.figure, 1)}>▼</button>
                          <select aria-label={`그림 ${f.figure} 크기`} value={sc(f.figure)} onChange={e => resize(f.figure, e.target.value)}>
                            {Object.entries(SZ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                          <label className="note"><input type="checkbox" checked={!!pin} onChange={e => togglePin(f.figure, e.target.checked)} /> 고정</label>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button className="btn" type="button" disabled={!pinsDirty} onClick={savePins}>수동 배치 저장</button>
          <button className="btn ghost" type="button" onClick={clearPins}>고정 모두 풀기</button>
          <span className="note">{pmsg2}</span>
        </div>
        <details>
          <summary className="note">계산 이력</summary>
          <ol className="note">
            {runs && !runs.length && <li>아직 없습니다.</li>}
            {runs?.map((r, i) => <li key={i}>{fmt(r.created_at)} · {r.pages}쪽 · {Object.entries(r.summary).map(([k, v]) => k + ' ' + v).join(', ')} · 시도 {r.trials}회 · {r.seconds}초 · {r.settings.template}/{r.settings.size} · {r.engine}</li>)}
          </ol>
        </details>
      </section>

      <section className="card" aria-labelledby="t-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="t-h">쪽 끝·넘김 자리 검사</h2>
          <div className="row">{turns && <><span className={'pill ' + (tTurn.length ? 'bad' : 'ok')}>넘김 자리 문제 {tTurn.length}</span><span className={'pill ' + (tIn.length ? 'warn' : 'ok')}>펼침면 안 {tIn.length}</span></>}</div>
        </div>
        <p className="note" style={{ margin: 0 }}>오른쪽 쪽의 끝은 독자가 <b>쪽을 넘겨야</b> 이어 읽을 수 있는 자리입니다. 펼침면 안(왼쪽→오른쪽)은 함께 보여서 덜 나쁩니다. 남은 자리는 그림 ▲▼·크기로 고치거나 원고(문장 길이)를 조정하세요. 줄을 누르면 미리보기에서 그 쪽으로 갑니다.</p>
        <div className="tbl">
          <table>
            <thead><tr><th>쪽</th><th>자리</th><th>문제</th><th>쪽 끝 내용</th></tr></thead>
            <tbody>
              {!turns ? <tr><td colSpan={4} className="note">아직 계산하지 않았습니다.</td></tr>
                : !turns.length ? <tr><td colSpan={4} className="note">문제 자리가 없습니다.</td></tr>
                : [...turns].sort((a, b) => Number(b.turn) - Number(a.turn) || a.page - b.page).map((x, i) => (
                  <tr key={i} style={{ cursor: 'pointer' }} onClick={() => gotoPage(x.page)}>
                    <td>{x.page}→{x.next}</td>
                    <td><span className={'pill ' + (x.turn ? 'bad' : 'warn')}>{x.turn ? '쪽 넘김' : '펼침면 안'}</span></td>
                    <td>{x.label}</td><td className="note">…{x.text}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="v-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="v-h">미리보기</h2>
          <label className="note"><input type="checkbox" checked={spread} onChange={e => setSpread(e.target.checked)} /> 펼침면으로 보기 (왼쪽=짝수 쪽 · 오른쪽 쪽 끝 주황 띠=넘김, 빨간 테두리=문제 자리)</label>
        </div>
        <iframe ref={frRef} className={css.fr} title="조판 미리보기" />
      </section>
    </main>
  );
}
