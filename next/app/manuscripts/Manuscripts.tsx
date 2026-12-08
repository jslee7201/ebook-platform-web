'use client';
// 원고 입력: 원본을 비공개 보관함에 보관하고 쪽별 글자를 꺼냄. 글자층이 없거나 깨진 쪽만 브라우저 OCR. 기존 manuscripts.html.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { getPdfjs, getTesseract } from '@/lib/cdn';
import { pageHref } from '@/lib/stages';
import css from './manuscripts.module.css';

type Book = { id: string; title: string };
type Page = { no: number; text: string; source: '텍스트층' | 'OCR'; state: '정상' | '없음' | '깨짐'; ratio: number; conf?: number };
type Ms = {
  id: string; book_id: string; kind: string; filename: string; storage_path: string; mime: string | null; size_bytes: number | null;
  pages: number | null; text_status: string; ocr_pages: number | null; original_request: string; note: string | null; created_at: string;
};
type Scan = null | { type: 'pdf' } | { type: 'doc' } | { type: 'error'; msg: string };
type Verdict = { st: string; ratio: number | null; bad: number; ocr: number };

const KINDS = ['저자 원고', '원서', '출간본', '기타'];
const REQ = ['불필요', '요청 필요', '요청함', '받음'];
// 한컴오피스가 깔린 PC는 docx를 'application/haansoftdocx'로 알려 주므로, 확장자로 표준 형식을 정함
const MIME: Record<string, string> = {
  '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.hwpx': 'application/hwp+zip', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};

// 글자층 판정: 한국어 문서인데 한글 비율이 낮으면 깨진 글자층(사용자 정의 글꼴 인코딩 등)
function judge(text: string, kind: string): Pick<Page, 'state' | 'ratio'> {
  const t = text.replace(/\s/g, '');
  if (t.length < 15) return { state: '없음', ratio: 0 };
  const hangul = (t.match(/[가-힣]/g) || []).length, latin = (t.match(/[A-Za-z]/g) || []).length, odd = (t.match(/[-�]|[\u0080-ÿ]/g) || []).length;
  const ratio = hangul / Math.max(1, hangul + latin + odd);
  const korean = ['저자 원고', '출간본'].includes(kind);
  return { state: (odd / t.length > 0.15 || (korean && ratio < 0.1 && t.length > 50)) ? '깨짐' : '정상', ratio };
}

function verdictOf(pages: Page[]): Verdict {
  const bad = pages.filter(p => p.state !== '정상' && p.source !== 'OCR').length, ocr = pages.filter(p => p.source === 'OCR').length;
  const ratio = pages.length ? pages.reduce((s, p) => s + p.ratio, 0) / pages.length : 0;
  const st = bad === 0 ? (ocr ? (ocr === pages.length ? 'OCR 완료' : '일부 OCR') : '추출 가능') : (pages.every(p => p.state === '없음') ? '텍스트층 없음' : '텍스트층 깨짐');
  return { st, ratio, bad, ocr };
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

export function Manuscripts() {
  const [books, setBooks] = useState<Book[]>([]);
  const [bookId, setBookId] = useState('');
  const [kind, setKind] = useState(KINDS[0]);
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [scan, setScan] = useState<Scan>(null);
  const [scanning, setScanning] = useState(false);
  const [ocr, setOcr] = useState<{ running: boolean; msg: string; pct: number }>({ running: false, msg: '', pct: 0 });
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [list, setList] = useState<Ms[] | null>(null);
  const [viewer, setViewer] = useState<{ name: string; text: string } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfRef = useRef<any>(null);
  const pagesRef = useRef<Page[]>([]);   // OCR·보관 중에는 최신 쪽 목록을 바로 읽어야 해서 따로 둠
  const updatePages = (p: Page[]) => { pagesRef.current = p; setPages(p); };

  const bookTitle = useMemo(() => Object.fromEntries(books.map(b => [b.id, b.title])), [books]);
  const v = useMemo(() => verdictOf(pages), [pages]);

  const loadList = useCallback(async () => {
    const { data } = await sb.from('manuscripts').select('*').order('created_at', { ascending: false });
    setList((data as Ms[]) || []);
  }, []);

  useEffect(() => {
    sb.from('books').select('id,title').order('title').then(({ data }) => {
      const b = (data as Book[]) || []; setBooks(b); setBookId(id => id || b[0]?.id || '');
    });
    sb.from('manuscripts').select('*').order('created_at', { ascending: false }).then(({ data }) => setList((data as Ms[]) || []));
  }, []);

  async function runScan(f: File, k = kind): Promise<Verdict | null> {
    setScanning(true); setScan(null); updatePages([]); setSaveMsg('');
    try {
      if (!isPdf(f)) { setScan({ type: 'doc' }); return null; }
      const lib = await getPdfjs();
      const pdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
      pdfRef.current = pdf; setScan({ type: 'pdf' });
      const acc: Page[] = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const tc = await (await pdf.getPage(i)).getTextContent();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const text = tc.items.map((it: any) => it.str + (it.hasEOL ? '\n' : '')).join('');
        acc.push({ no: i, text, source: '텍스트층', ...judge(text, k) });
        if (i % 5 === 0) updatePages([...acc]);
      }
      updatePages([...acc]);
      return verdictOf(acc);
    } catch (e) {
      setScan({ type: 'error', msg: (e as Error).message });
      return null;
    } finally { setScanning(false); }
  }

  async function runOcr() {
    const todo = pagesRef.current.filter(p => p.state !== '정상' && p.source !== 'OCR').map(p => p.no);
    if (!todo.length) return;
    setOcr({ running: true, msg: '한국어 인식 준비 중…', pct: 0 });
    const T = await getTesseract();
    const worker = await T.createWorker(['kor', 'eng']);
    const confs: number[] = [];
    for (const no of todo) {
      const page = await pdfRef.current.getPage(no), vp = page.getViewport({ scale: 2 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const { data } = await worker.recognize(c);
      confs.push(data.confidence);
      updatePages(pagesRef.current.map(p => (p.no === no ? { ...p, text: data.text, source: 'OCR', conf: data.confidence, state: '정상' } : p)));
      setOcr({ running: true, pct: confs.length / todo.length * 100, msg: `${confs.length} / ${todo.length}쪽 · 평균 신뢰도 ${Math.round(confs.reduce((a, b) => a + b, 0) / confs.length)}` });
    }
    await worker.terminate();
    setOcr(o => ({ ...o, running: false }));
  }

  async function save(f: File, name: string) {
    setSaving(true); setSaveMsg('보관 중…');
    try {
      const ps = pagesRef.current;
      const vv: Verdict = ps.length ? verdictOf(ps) : { st: '추출 가능', ratio: null, bad: 0, ocr: 0 };
      const ext = (name.match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
      const path = `${bookId}/${crypto.randomUUID()}${ext}`;
      const ctype = MIME[ext] || f.type || 'application/octet-stream';
      const up = await sb.storage.from('manuscripts').upload(path, f, { contentType: ctype });
      if (up.error) throw up.error;
      const { data: ms, error } = await sb.from('manuscripts').insert({
        book_id: bookId, kind, filename: name, storage_path: path, mime: ctype, size_bytes: f.size, pages: ps.length || null,
        text_status: vv.st, hangul_ratio: vv.ratio, ocr_pages: ps.filter(p => p.source === 'OCR').length,
        ocr_engine: ps.some(p => p.source === 'OCR') ? 'tesseract.js 5.1 (kor+eng)' : null,
        original_request: (vv.bad || vv.ocr) ? '요청 필요' : '불필요', note: note.trim() || null,
      }).select().single();
      if (error) throw error;
      for (let i = 0; i < ps.length; i += 50) {
        const chunk = ps.slice(i, i + 50).map(p => ({ manuscript_id: ms.id, page_no: p.no, source: p.source, text: p.text, confidence: p.conf ?? null }));
        const r = await sb.from('manuscript_pages').insert(chunk); if (r.error) throw r.error;
      }
      setSaveMsg('보관했습니다.'); loadList(); return ms;
    } catch (e) {
      setSaveMsg('보관하지 못했습니다: ' + ((e as Error).message || e)); throw e;
    } finally { setSaving(false); }
  }

  // 시험용: 주소의 파일로 같은 과정을 실행 (예: __intake('http://localhost:8765/a.pdf','a.pdf','출간본', true))
  useEffect(() => {
    const w = window as unknown as { __intake?: unknown };
    w.__intake = async (url: string, name: string, k: string, doSave: boolean) => {
      const b = await (await fetch(url)).blob(); const f = new File([b], name, { type: b.type || 'application/pdf' });
      setKind(k); setFile(f);
      const r = await runScan(f, k); if (r?.bad) await runOcr(); if (doSave) await save(f, name);
      const ps = pagesRef.current;
      return { pages: ps.length, status: verdictOf(ps).st, ocr: ps.filter(p => p.source === 'OCR').length, sample: ps[0]?.text.slice(0, 200) };
    };
    return () => { delete w.__intake; };
  });

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setFile(f); setScan(null); updatePages([]); setOcr({ running: false, msg: '', pct: 0 }); setSaveMsg('');
    if (f) runScan(f);   // 파일을 고르면 바로 검사 (검사 버튼을 따로 누르지 않아도 보관 단계가 나옴)
  }

  async function view(m: Ms) {
    const { data } = await sb.from('manuscript_pages').select('page_no,source,text,confidence').eq('manuscript_id', m.id).order('page_no');
    setViewer({
      name: m.filename,
      text: (data || []).map(p => `── ${p.page_no}쪽 (${p.source}${p.confidence ? ', 신뢰도 ' + Math.round(p.confidence) : ''}) ──\n${p.text || ''}`).join('\n\n') || '글자 데이터가 없습니다(구조화 원고는 변환 도구에서 처리).',
    });
  }
  async function download(path: string) {
    const { data, error } = await sb.storage.from('manuscripts').createSignedUrl(path, 120);
    if (data) window.open(data.signedUrl, '_blank', 'noopener'); else alert(error?.message);
  }
  async function setReq(id: string, value: string) {
    setList(l => l?.map(m => (m.id === id ? { ...m, original_request: value } : m)) ?? l);
    await sb.from('manuscripts').update({ original_request: value }).eq('id', id);
  }

  const showSave = scan?.type === 'pdf' ? !scanning : scan?.type === 'doc';
  const showOcr = scan?.type === 'pdf' && !scanning && (v.bad > 0 || ocr.running);

  return (
    <main>
      <div>
        <h1>원고 입력</h1>
        <p className="muted" style={{ margin: 0 }}>원고 파일을 올리면 원본을 비공개 보관함에 보관하고 쪽별 글자를 꺼냅니다. PDF에 글자층이 없거나 깨져 있으면(예: 출간본 PDF) 그 쪽만 브라우저에서 OCR로 읽고, 글자를 꺼낼 수 있는 원본을 요청하도록 표시합니다.</p>
      </div>

      <section className="card" aria-labelledby="u-h">
        <h2 id="u-h">1. 파일 선택과 검사</h2>
        <div className="row">
          <label className="note" htmlFor="book">책</label>
          <select id="book" value={bookId} onChange={e => setBookId(e.target.value)}>{books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}</select>
          <label className="note" htmlFor="kind">종류</label>
          <select id="kind" value={kind} onChange={e => setKind(e.target.value)}>{KINDS.map(k => <option key={k}>{k}</option>)}</select>
          <label className="note" htmlFor="file">파일</label>
          <input id="file" type="file" accept=".pdf,.hwpx,.docx,.png,.jpg,.jpeg" onChange={onFile} />
          <button className="btn" type="button" disabled={!file || scanning} onClick={() => file && runScan(file)}>글자층 검사</button>
        </div>
        {scan && (
          <div style={{ display: 'grid', gap: 10 }}>
            {scan.type === 'error' ? <div className="row"><span className="pill bad">파일을 읽지 못했습니다: {scan.msg}</span></div>
              : scan.type === 'doc' ? (
                <div className="row"><span className="pill ok">구조화 원고</span><span className="note">HWPX·DOCX는 글자가 들어 있는 원본이라 OCR이 필요 없습니다. 보관 후 변환 도구로 구조화합니다.</span></div>
              ) : <>
                {!scanning && (
                  <div className="row">
                    <span className={'pill ' + (v.bad ? 'bad' : 'ok')}>{v.st}</span><span className="pill">{pages.length}쪽</span>
                    <span className="pill">한글 비율 {Math.round((v.ratio ?? 0) * 100)}%</span>
                    {v.bad > 0 && <span className="pill warn">OCR 대상 {v.bad}쪽</span>}
                    {(v.bad > 0 || v.ocr > 0) && <span className="pill warn">추출 가능한 원본 요청 필요</span>}
                  </div>
                )}
                <div className={css.pages} aria-label="쪽별 상태">
                  {pages.map(p => (
                    <div key={p.no} className={`${css.pg} ${p.source === 'OCR' ? css.ocr : p.state === '정상' ? css.ok : css.bad}`} title={p.state + (p.conf ? ' · 신뢰도 ' + Math.round(p.conf) : '')}>{p.no}쪽</div>
                  ))}
                </div>
                <p className="note" style={{ margin: 0 }}>초록 = 글자층 정상, 빨강 = 글자층 없음·깨짐(OCR 대상), 파랑 = OCR 완료</p>
                <label className="note" htmlFor="sample">꺼낸 글자 미리보기</label>
                <pre className={css.sample} id="sample">{pages.slice(0, 3).map(p => `── ${p.no}쪽 (${p.source}) ──\n${p.text.slice(0, 600)}`).join('\n\n')}</pre>
              </>}
          </div>
        )}
      </section>

      {showOcr && (
        <section className="card" aria-labelledby="o-h">
          <h2 id="o-h">2. OCR</h2>
          <p className="note" style={{ margin: 0 }}>글자층이 없는 쪽을 한국어·영어 OCR로 읽습니다. 처음 한 번은 한국어 인식 데이터를 내려받느라 시간이 걸립니다. 쪽당 수 초~수십 초.</p>
          <div className="row"><button className="btn" type="button" disabled={ocr.running} onClick={runOcr}>OCR 실행</button><span className="muted">{ocr.msg}</span></div>
          <div className={css.bar}><i style={{ width: ocr.pct + '%' }} /></div>
        </section>
      )}

      {showSave && (
        <section className="card" aria-labelledby="s-h">
          <h2 id="s-h">3. 보관</h2>
          <div className="row"><label className="note" htmlFor="note">메모</label><input id="note" style={{ flex: 1 }} value={note} onChange={e => setNote(e.target.value)} placeholder="예: 출간본 PDF, 인쇄소 최종본" /></div>
          <div className="row">
            <button className="btn" type="button" disabled={saving || !file || !bookId} onClick={() => file && save(file, file.name).catch(() => {})}>원본과 글자 보관</button>
            <span className="muted">{saveMsg}</span>
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="l-h">
        <h2 id="l-h">보관된 원고</h2>
        <div className="tbl">
          <table>
            <thead><tr><th>파일</th><th>책·종류</th><th>쪽</th><th>글자 상태</th><th>추출 가능한 원본</th><th></th></tr></thead>
            <tbody>
              {!list ? <tr><td colSpan={6} className="note">불러오는 중…</td></tr>
                : !list.length ? <tr><td colSpan={6} className="note">아직 보관된 원고가 없습니다.</td></tr>
                : list.map(m => (
                  <tr key={m.id}>
                    <td><b>{m.filename}</b><br /><span className="note">{new Date(m.created_at).toLocaleString('ko-KR')} · {Math.round((m.size_bytes || 0) / 1024)} KB{m.note ? ' · ' + m.note : ''}</span></td>
                    <td>{bookTitle[m.book_id] || ''}<br /><span className="pill">{m.kind}</span></td>
                    <td>{m.pages ?? '-'}</td>
                    <td>
                      <span className={'pill ' + (['추출 가능', 'OCR 완료'].includes(m.text_status) ? 'ok' : 'warn')}>{m.text_status}</span>
                      {!!m.ocr_pages && <><br /><span className="note">OCR {m.ocr_pages}쪽</span></>}
                    </td>
                    <td>
                      <select aria-label="추출 가능한 원본 요청 상태" value={m.original_request} onChange={e => setReq(m.id, e.target.value)}>
                        {REQ.map(s => <option key={s}>{s}</option>)}
                      </select>
                    </td>
                    <td className="row">
                      <button className="btn ghost" type="button" onClick={() => view(m)}>글자 보기</button>
                      <button className="btn ghost" type="button" onClick={() => download(m.storage_path)}>원본</button>
                      {(m.mime || '').includes('pdf') && <a className="btn ghost" href={pageHref('convert', `ms=${m.id}`)}>변환 확인</a>}
                      {/\.(hwpx|docx)$/i.test(m.filename || '') && <a className="btn ghost" href={pageHref('structure', `ms=${m.id}`)}>구조 확인</a>}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {viewer && (
          <div className="card" style={{ padding: 12 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><b>{viewer.name}</b><button className="btn ghost" type="button" onClick={() => setViewer(null)}>닫기</button></div>
            <pre className={css.sample} style={{ maxHeight: 420 }}>{viewer.text}</pre>
          </div>
        )}
      </section>
    </main>
  );
}
