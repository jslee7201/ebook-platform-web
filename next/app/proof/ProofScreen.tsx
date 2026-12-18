'use client';
// 확인본 넘겨 보기(팀 화면): 조판 PDF를 쪽 사진 '확인본 v1, v2…'로 고정하고, 펼침면으로 넘겨 보고, 저자에게 기한 있는 링크를 보낸다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { clampPage, estimateMb, linkState, newToken, pagePath, sha256Hex, shareUrl, visibleProofs } from '@/lib/proof';
import { Flipbook } from './Flipbook';
import { countPdfPages, renderPdfToJpegs } from './makeProof';
import s from './proof.module.css';

type Book = { id: string; title: string };
type Kind = '인쇄용' | 'e-book' | '기타';
type Proof = {
  id: number; book_id: string; version: number; label: string; kind: Kind; status: '만드는 중' | '완료';
  pages: number | null; page_w: number | null; page_h: number | null; bytes: number | null;
  created_by: string | null; created_at: string;
};
type Link = { id: number; proof_id: number; note: string | null; expires_at: string; revoked_at: string | null; created_at: string };

const BUCKET = 'proof-pages';
const KINDS: Kind[] = ['인쇄용', 'e-book', '기타'];
const DAYS = [7, 14, 30];
const ymd = (t: string) => new Date(t).toLocaleDateString('sv-SE'); // YYYY-MM-DD

/** 확인본 사진 폴더를 비우고, 다 지워졌을 때만 행을 지운다('정리하기'·관리자 지우기 공용). */
async function deleteProof(book: string, proof: Pick<Proof, 'id' | 'pages'>): Promise<{ failed: number; error?: string }> {
  const dir = `${book}/${proof.id}`;
  const { data: files, error: le } = await sb.storage.from(BUCKET).list(dir, { limit: 2000 });
  if (le) return { failed: proof.pages || 1, error: le.message };
  const paths = (files || []).map((f) => `${dir}/${f.name}`);
  if (paths.length) {
    const { data: gone, error: re } = await sb.storage.from(BUCKET).remove(paths);
    if (re) return { failed: paths.length, error: re.message };
    const failed = paths.length - (gone?.length ?? 0);
    if (failed > 0) return { failed };
  }
  const { error: de } = await sb.from('proofs').delete().eq('id', proof.id);
  if (de) return { failed: 0, error: de.message };
  return { failed: 0 };
}

/** 만드는 중 행이 30분 넘게 그대로면 멈춘 것으로 본다(다른 탭에서 만드는 중일 수 있음). */
const stale = (p: Proof) => Date.now() - new Date(p.created_at).getTime() > 30 * 60000;

export function ProofScreen() {
  const { session, profile } = useAuth();
  const uid = session?.user.id ?? null;
  const isAdmin = profile?.role === 'admin';
  const router = useRouter();
  const params = useSearchParams();
  const [first] = useState(() => ({ book: params.get('book'), v: Number(params.get('v')) || null, p: Number(params.get('p')) || 1 }));

  const [books, setBooks] = useState<Book[]>([]);
  const [book, setBook] = useState<string | undefined>(undefined);
  const [rows, setRows] = useState<Proof[]>([]);
  const [ver, setVer] = useState<number | null>(first.v);
  const [startPage, setStartPage] = useState(first.p);
  const [listMsg, setListMsg] = useState<{ t: string; bad: boolean } | null>(null);
  const bookRef = useRef<string | undefined>(undefined);
  const pendingV = useRef<number | null>(first.v); // 주소의 v가 실제로 있는지 첫 목록에서 확인

  const [makingId, setMakingId] = useState<number | null>(null); // 이 탭에서 지금 만드는 확인본
  const [failedIds, setFailedIds] = useState<number[]>([]); // 이 탭에서 만들다 실패한 확인본(바로 정리 가능)
  const { done, mine: mineAll } = visibleProofs(rows, uid);
  const mine = mineAll.filter((r) => r.id !== makingId);
  const proof = done.find((r) => r.version === ver) ?? null;
  const proofId = proof?.id ?? null;
  const proofPages = proof?.pages ?? 0;

  // ---------- 주소(?book=&v=&p=) ----------
  const writeUrl = useCallback((b: string | undefined, v: number | null, p?: number, flip = false) => {
    const q = new URLSearchParams();
    if (b) q.set('book', b);
    if (v) q.set('v', String(v));
    if (v && p && p > 1) q.set('p', String(p));
    const url = `/proof${q.size ? '?' + q : ''}`;
    if (flip) window.history.replaceState(null, '', url); // 쪽 넘김은 화면을 다시 그리지 않고 주소만 바꿈
    else router.replace(url, { scroll: false });
  }, [router]);

  // ---------- 불러오기 ----------
  const loadBooks = useCallback(async () => {
    const { data, error } = await sb.from('books').select('id,title').order('title');
    if (error) setListMsg({ t: '책 목록을 불러오지 못했습니다: ' + error.message, bad: true });
    const list = (data as Book[]) || [];
    setBooks(list);
    if (first.book && !list.some((b) => b.id === first.book)) {
      // 주소의 책이 없으면 첫 책으로, 판은 고르지 않음
      pendingV.current = null;
      setVer(null); setStartPage(1);
      if (list[0]) writeUrl(list[0].id, null);
    }
    setBook((prev) => prev ?? (list.find((b) => b.id === first.book) || list[0])?.id);
  }, [first, writeUrl]);

  const loadProofs = useCallback(async (b: string) => {
    const { data, error } = await sb.from('proofs').select('*').eq('book_id', b).order('version', { ascending: false });
    if (bookRef.current !== b) return;
    if (error) setListMsg({ t: '확인본 목록을 불러오지 못했습니다: ' + error.message, bad: true });
    const list = (data as Proof[]) || [];
    setRows(list);
    const v = pendingV.current;
    pendingV.current = null;
    if (v !== null && !list.some((r) => r.version === v && r.status === '완료')) {
      // 주소의 판이 없으면 고르지 않고 주소도 맞춤
      setVer(null); setStartPage(1); writeUrl(b, null);
    }
  }, [writeUrl]);

  // 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadBooks(); }, [loadBooks]);
  useEffect(() => {
    bookRef.current = book;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (book) loadProofs(book);
  }, [book, loadProofs]);

  function pickBook(b: string) {
    if (b === book) return;
    pendingV.current = null;
    setBook(b); setRows([]); setVer(null); setStartPage(1); setListMsg(null); setMade(null); setSigStuck(null);
    writeUrl(b, null);
  }
  function openProof(v: number, p = 1) {
    if (v !== ver) { setMade(null); setSigStuck(null); }
    setVer(v); setStartPage(p);
    writeUrl(book, v, p);
  }

  // ---------- 서명 URL(1시간): 확인본을 고를 때·사진이 깨졌을 때만 새로 받음 ----------
  const [sig, setSig] = useState<{ proofId: number; urls: string[]; err?: string } | null>(null);
  const [sigTick, setSigTick] = useState(0);
  useEffect(() => {
    if (!book || proofId === null || !proofPages) return;
    let alive = true;
    const paths = Array.from({ length: proofPages }, (_, i) => pagePath(book, proofId, i + 1));
    sb.storage.from(BUCKET).createSignedUrls(paths, 3600).then(({ data, error }) => {
      if (!alive) return;
      const urls = (data || []).map((d) => d.signedUrl || '');
      const bad = error?.message || (urls.length !== paths.length || urls.some((u) => !u) ? '일부 쪽 사진의 주소를 받지 못했습니다.' : '');
      setSig({ proofId, urls, err: bad || undefined });
    });
    return () => { alive = false; };
  }, [book, proofId, proofPages, sigTick]);
  const urls = sig && sig.proofId === proofId ? sig : null;

  const onPage = useCallback((p: number) => { writeUrl(book, ver, p, true); }, [writeUrl, book, ver]);
  // 사진이 깨지면 다시 받되, 같은 확인본은 60초에 한 번까지. 그 안에 또 깨지면 멈추고 안내.
  const lastRefetch = useRef<{ proofId: number; at: number } | null>(null);
  const [sigStuck, setSigStuck] = useState<number | null>(null);
  const proofIdRef = useRef<number | null>(null);
  useEffect(() => { proofIdRef.current = proofId; }, [proofId]);
  const onImageError = useCallback(() => {
    const id = proofIdRef.current;
    if (id === null) return;
    // 사진 오류 때 부르는 콜백(렌더 중이 아님)
    // eslint-disable-next-line react-hooks/purity
    const t = Date.now(), last = lastRefetch.current;
    if (last && last.proofId === id && t - last.at < 60000) { setSigStuck(id); return; }
    lastRefetch.current = { proofId: id, at: t };
    setSigTick((n) => n + 1);
  }, []);

  // ---------- 이름 고치기 ----------
  async function saveLabel(p: Proof, el: HTMLInputElement) {
    const label = el.value.trim();
    if (!label || label === p.label) { el.value = p.label; return; }
    const { error } = await sb.from('proofs').update({ label }).eq('id', p.id);
    if (error) el.value = p.label; // 실패하면 DB 값으로 되돌림
    setListMsg(error ? { t: '이름을 바꾸지 못했습니다: ' + error.message, bad: true } : { t: `v${p.version} 이름을 바꿨습니다.`, bad: false });
    if (book) loadProofs(book);
  }

  // ---------- 정리하기·지우기 ----------
  const [busyDel, setBusyDel] = useState<number | null>(null);
  async function cleanUp(p: Proof) {
    if (!book) return;
    setBusyDel(p.id);
    const r = await deleteProof(book, p);
    setBusyDel(null);
    setListMsg(r.error ? { t: '정리하지 못했습니다: ' + r.error, bad: true }
      : r.failed ? { t: `사진 ${r.failed}장을 못 지웠습니다. 다시 눌러 주세요.`, bad: true }
      : { t: `만들다 멈춘 v${p.version}을 정리했습니다.`, bad: false });
    loadProofs(book);
  }
  async function removeProof(p: Proof) {
    if (!book || !isAdmin) return;
    if (!confirm(`v${p.version} ${p.label}의 사진 ${p.pages ?? 0}장과 링크를 지웁니다. 되돌릴 수 없습니다.`)) return;
    setBusyDel(p.id);
    const r = await deleteProof(book, p);
    setBusyDel(null);
    if (r.error) setListMsg({ t: '지우지 못했습니다: ' + r.error, bad: true });
    else if (r.failed) setListMsg({ t: `사진 ${r.failed}장을 못 지웠습니다. 다시 눌러 주세요.`, bad: true });
    else {
      setListMsg({ t: `v${p.version} ${p.label}을 지웠습니다.`, bad: false });
      setVer(null); setMade(null); writeUrl(book, null);
    }
    loadProofs(book);
  }

  // ---------- 확인본 만들기 ----------
  const [file, setFile] = useState<File | null>(null);
  const [estPages, setEstPages] = useState<number | null>(null);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<Kind>('인쇄용');
  const [making, setMaking] = useState(false);
  const [progress, setProgress] = useState<{ n: number; total: number } | null>(null);
  const [makeMsg, setMakeMsg] = useState<{ t: string; bad: boolean } | null>(null);

  const fileSeq = useRef(0);
  const makingRef = useRef(false);
  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    const seq = ++fileSeq.current; // 빨리 두 번 고르면 앞의 결과는 버림
    setFile(f); setEstPages(null); setMakeMsg(null);
    if (!f) return;
    try {
      const n = await countPdfPages(f);
      if (seq === fileSeq.current) setEstPages(n);
    } catch (err) {
      if (seq === fileSeq.current) setMakeMsg({ t: 'PDF를 읽지 못했습니다: ' + (err instanceof Error ? err.message : String(err)), bad: true });
    }
  }

  async function make() {
    const b = book;
    if (!b || !file || !label.trim() || makingRef.current) return;
    makingRef.current = true;
    setMaking(true); setMakeMsg(null); setProgress(null);
    const ins = await sb.from('proofs').insert({ book_id: b, label: label.trim(), kind }).select('id,version').single();
    if (ins.error || !ins.data) {
      makingRef.current = false;
      setMaking(false);
      setMakeMsg({ t: '확인본을 만들지 못했습니다: ' + (ins.error?.message ?? '알 수 없는 오류'), bad: true });
      return;
    }
    const { id, version } = ins.data as { id: number; version: number };
    setMakingId(id);
    let started = false, at = 1, bytes = 0, pw = 0, ph = 0;
    try {
      const pages = await renderPdfToJpegs(file, async (n, total, blob, w, h) => {
        started = true; at = n;
        setProgress({ n, total });
        const { error } = await sb.storage.from(BUCKET).upload(pagePath(b, id, n), blob, { contentType: 'image/jpeg', upsert: true });
        if (error) throw new Error(error.message);
        bytes += blob.size;
        if (n === 1) { pw = w; ph = h; }
      });
      const { data: upd, error } = await sb.from('proofs').update({ pages, bytes, page_w: pw, page_h: ph, status: '완료' }).eq('id', id).select('id').single();
      if (error || !upd) throw new Error(error?.message ?? '확인본 정보를 저장하지 못했습니다.');
      setMakeMsg({ t: `확인본 v${version}(${pages}쪽)을 만들었습니다.`, bad: false });
      setFile(null); setEstPages(null); setLabel('');
      if (bookRef.current === b) { await loadProofs(b); openProof(version); }
    } catch (err) {
      const em = err instanceof Error ? err.message : String(err);
      if (!started) setMakeMsg({ t: `PDF를 열지 못했습니다: ${em}. 아래 "만들다 멈춘 확인본"에서 정리할 수 있습니다.`, bad: true });
      else setMakeMsg({ t: `${at}쪽에서 멈췄습니다: ${em}. 아래 "만들다 멈춘 확인본"에서 정리할 수 있습니다.`, bad: true });
      setFailedIds((xs) => [...xs, id]);
      if (bookRef.current === b) loadProofs(b);
    } finally {
      makingRef.current = false;
      setMakingId(null);
      setMaking(false); setProgress(null);
    }
  }

  // ---------- 저자에게 보낼 링크 ----------
  const [links, setLinks] = useState<Link[]>([]);
  const [now, setNow] = useState<Date | null>(null);
  const [note, setNote] = useState('');
  const [days, setDays] = useState(14);
  const [made, setMade] = useState<{ proofId: number; url: string } | null>(null);
  const [linkMsg, setLinkMsg] = useState<{ t: string; bad: boolean } | null>(null);

  const loadLinks = useCallback(async (pid: number) => {
    const { data } = await sb.from('proof_links').select('id,proof_id,note,expires_at,revoked_at,created_at').eq('proof_id', pid).order('created_at', { ascending: false });
    setLinks(((data as Link[]) || []).filter((l) => l.proof_id === pid));
    setNow(new Date());
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (proofId !== null) loadLinks(proofId);
  }, [proofId, loadLinks]);
  const shownLinks = links.filter((l) => l.proof_id === proofId);

  const linkingRef = useRef(false);
  async function makeLink() {
    if (proofId === null || linkingRef.current) return;
    linkingRef.current = true;
    setLinkMsg(null);
    const pid = proofId;
    let error: { message: string } | null = null;
    let token = '';
    try {
      token = newToken();
      const token_hash = await sha256Hex(token);
      const expires_at = new Date(Date.now() + days * 86400000).toISOString();
      ({ error } = await sb.from('proof_links').insert({ proof_id: pid, token_hash, expires_at, note: note.trim() || null }));
    } finally {
      linkingRef.current = false;
    }
    if (error) { setLinkMsg({ t: '링크를 만들지 못했습니다: ' + error.message, bad: true }); return; }
    setMade({ proofId: pid, url: shareUrl(location.origin, token) });
    setNote('');
    loadLinks(pid);
  }
  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setLinkMsg({ t: '복사했습니다.', bad: false });
    } catch {
      setLinkMsg({ t: '복사하지 못했습니다. 칸을 눌러 직접 복사해 주세요.', bad: true });
    }
  }
  async function revoke(l: Link) {
    const { error } = await sb.from('proof_links').update({ revoked_at: new Date().toISOString() }).eq('id', l.id);
    setLinkMsg(error ? { t: '거두지 못했습니다: ' + error.message, bad: true } : { t: '링크를 거뒀습니다.', bad: false });
    loadLinks(l.proof_id);
  }
  const madeUrl = made && made.proofId === proofId ? made.url : null;

  return (
    <main>
      <div>
        <h1>확인본 넘겨 보기</h1>
        <p className="muted" style={{ margin: 0 }}>조판 PDF를 쪽 사진으로 고정해 <b>확인본 v1, v2…</b>로 남깁니다. 팀은 여기서 펼침면으로 넘겨 보고, 저자에게는 기한 있는 링크를 보냅니다. 한 번 만든 확인본은 바뀌지 않습니다.</p>
      </div>
      <div className="row" role="tablist" aria-label="책 선택">
        {books.map((b) => <button key={b.id} role="tab" type="button" className={'btn' + (b.id === book ? '' : ' ghost')} aria-selected={b.id === book} onClick={() => pickBook(b.id)}>{b.title}</button>)}
      </div>

      <section className="card" aria-labelledby="pl-h">
        <h2 id="pl-h">확인본</h2>
        {listMsg && <div className={'msg' + (listMsg.bad ? ' bad' : '')}>{listMsg.t}</div>}
        {done.length === 0 ? <p className="note">아직 확인본이 없습니다. 아래 &apos;확인본 만들기&apos;에서 조판 PDF를 올리세요.</p> : (
          <div className="tbl">
            <table className={s.list}>
              <thead><tr><th>판</th><th>이름</th><th>종류</th><th>쪽 수</th><th>만든 날</th><th></th></tr></thead>
              <tbody>
                {done.map((p) => (
                  <tr key={p.id} aria-current={p.id === proofId ? 'true' : undefined}>
                    <td><b>v{p.version}</b></td>
                    <td><input key={p.label} className={s.label} defaultValue={p.label} aria-label={`v${p.version} 이름`} onBlur={(e) => saveLabel(p, e.currentTarget)} /></td>
                    <td>{p.kind}</td>
                    <td>{p.pages ?? ''}</td>
                    <td>{ymd(p.created_at)}</td>
                    <td><button type="button" className={'btn' + (p.id === proofId ? '' : ' ghost')} onClick={() => openProof(p.version)}>{p.id === proofId ? '보는 중' : '넘겨 보기'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {mine.length > 0 && (
          <div className={s.stuck}>
            <b>만들다 멈춘 확인본</b>
            {mine.map((p) => (
              <div key={p.id} className="row">
                <span>v{p.version} {p.label} · {ymd(p.created_at)}</span>
                {stale(p) || failedIds.includes(p.id) ? <button type="button" className="btn ghost" disabled={busyDel === p.id} onClick={() => cleanUp(p)}>{busyDel === p.id ? '정리하는 중…' : '정리하기'}</button>
                  : <span className="note">만드는 중…</span>}
              </div>
            ))}
          </div>
        )}
      </section>

      <details className="card">
        <summary><b>확인본 만들기</b> <span className="note">조판 PDF → 쪽 사진(긴 변 1600px)</span></summary>
        <div className="form">
          <label htmlFor="pf-file">PDF 파일</label>
          <input id="pf-file" type="file" accept="application/pdf,.pdf" onChange={pickFile} disabled={making} />
          <label htmlFor="pf-label">이름</label>
          <input id="pf-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="예: 1교 저자 확인용" disabled={making} />
          <label htmlFor="pf-kind">종류</label>
          <select id="pf-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} disabled={making}>
            {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </div>
        {estPages !== null && <p className="note">{estPages}쪽 · 예상 용량 약 {estimateMb(estPages)}MB</p>}
        <div className="row">
          <button type="button" className="btn" disabled={!book || !file || !label.trim() || making} onClick={make}>{making ? '만드는 중…' : '만들기'}</button>
          {!label.trim() && file && <span className="note">이름을 넣어 주세요.</span>}
          {progress && <span className="note">{progress.n}/{progress.total}쪽 올리는 중</span>}
        </div>
        {progress && <div className={s.progress}><div style={{ width: `${(progress.n / progress.total) * 100}%` }} /></div>}
        {makeMsg && <div className={'msg' + (makeMsg.bad ? ' bad' : '')}>{makeMsg.t}</div>}
      </details>

      {proof && (
        <section className="card" aria-labelledby="pv-h">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 id="pv-h">v{proof.version} {proof.label} <span className="pill">{proof.kind}</span> <span className="note">{proof.pages}쪽</span></h2>
            {isAdmin && <button type="button" className="btn ghost" disabled={busyDel === proof.id} onClick={() => removeProof(proof)}>{busyDel === proof.id ? '지우는 중…' : '이 확인본 지우기'}</button>}
          </div>
          {sigStuck === proof.id && <p className="msg bad">사진을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>}
          {!urls ? <p className="note">쪽 사진을 불러오는 중…</p>
            : urls.err ? <p className="msg bad">{urls.err}</p>
            : <Flipbook key={proof.id} urls={urls.urls} startPage={clampPage(startPage, urls.urls.length)} onPage={onPage} onImageError={onImageError} />}
        </section>
      )}

      {proof && (
        <section className="card" aria-labelledby="lk-h">
          <h2 id="lk-h">저자에게 보낼 링크</h2>
          <p className="note">로그인 없이 이 확인본(v{proof.version})만 넘겨 볼 수 있는 링크입니다. 기한이 지나거나 거두면 열리지 않습니다.</p>
          <div className="row">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="받는 사람 메모(예: 김저자 교수)" aria-label="받는 사람 메모" style={{ flex: 1 }} />
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="기한">
              {DAYS.map((d) => <option key={d} value={d}>{d}일</option>)}
            </select>
            <button type="button" className="btn" onClick={makeLink}>링크 만들기</button>
          </div>
          {madeUrl && (
            <div className={s.made}>
              <div className="row">
                <input readOnly value={madeUrl} aria-label="만든 링크" onFocus={(e) => e.currentTarget.select()} style={{ flex: 1 }} />
                <button type="button" className="btn" onClick={() => copyLink(madeUrl)}>복사</button>
              </div>
              <p className="note">이 링크는 지금만 보입니다. 잃어버리면 새로 만드세요.</p>
            </div>
          )}
          {linkMsg && <div className={'msg' + (linkMsg.bad ? ' bad' : '')}>{linkMsg.t}</div>}
          {shownLinks.length > 0 && now && (
            <div className="tbl">
              <table className={s.list}>
                <thead><tr><th>메모</th><th>만든 날</th><th>기한</th><th>상태</th><th></th></tr></thead>
                <tbody>
                  {shownLinks.map((l) => {
                    const st = linkState(l, now);
                    return (
                      <tr key={l.id}>
                        <td>{l.note || <span className="note">(메모 없음)</span>}</td>
                        <td>{ymd(l.created_at)}</td>
                        <td>{ymd(l.expires_at)}</td>
                        <td><span className={'pill' + (st === '쓸 수 있음' ? ' ok' : st === '거둠' ? ' bad' : ' warn')}>{st}</span></td>
                        <td>{st === '쓸 수 있음' && <button type="button" className="btn ghost" onClick={() => revoke(l)}>거두기</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
