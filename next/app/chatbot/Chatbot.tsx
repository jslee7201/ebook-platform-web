'use client';
// 챗봇 거절 관리: 책 색인 올리기, 시험 대화(맞음·틀림 피드백), 판정 평가(혼동 행렬), 사유별 안내 문구, 평가 세트. 기존 chatbot.html.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { ChatBot } from '@/lib/engine/chatbot';
import css from './chatbot.module.css';

type Book = { id: string; title: string; work_type: string | null };
type Chunk = { id: string; text: string; sec?: string; ch?: string | number; kind?: string };
type Corpus = {
  book_id: string; chunks: Chunk[]; terms: { ko: string; en?: string; alt?: string }[];
  content: { samples?: { q: string; a: string; src?: string[] }[] }; scope_note: string | null;
  version: number; updated_at: string;
};
type Pol = { reason: string; message: string; sort: number; updated_at: string };
type Case = { id: number; question: string; expected: string; origin: string; active: boolean };
type Run = { created_at: string; engine_version: string; total: number; passed: number; by_reason: { _urgent_miss?: number } };
type Ans = {
  reason: string | null; message: string; rule?: string; mode?: string; top?: number | null;
  sources?: string[]; related?: { id: string }[]; unknown?: string[];
};
type Bot = { answer: (q: string) => Ans; label: (id: string) => string };
type Msg =
  | { k: 'u'; text: string }
  | { k: 'b'; r: Ans; logId: number | null; q?: string; done?: { which: 'ok' | 'ng'; text: string } };
type Ev = {
  m: Record<string, Record<string, number>>; total: number; passed: number;
  byOrigin: Record<string, [number, number]>; urgentMiss: number; unsafe: number;
  fails: { c: Case; got: Ans }[];
};

const L = ChatBot.LABEL as Record<string, string>, RS = ChatBot.REASONS as string[];
const fmt = (t: string) => new Date(t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
const Pill = ({ r }: { r: string }) => <span className={`pill ${css['r-' + r] ?? ''}`}>{L[r] || r}</span>;

export function Chatbot() {
  const { session, profile } = useAuth();
  const uid = session?.user.id ?? null;
  const isAdmin = profile?.role === 'admin';
  const [books, setBooks] = useState<Book[]>([]);
  const [cur, setCur] = useState<string | undefined>(undefined);
  const [corpus, setCorpus] = useState<Corpus | null>(null);
  const [pols, setPols] = useState<Pol[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cases, setCases] = useState<Case[]>([]);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [chat, setChat] = useState<Msg[]>([]);
  const [cin, setCin] = useState('');
  const [cmsg, setCmsg] = useState<{ bad: boolean; t: string } | null>(null);
  const [pmsg, setPmsg] = useState<{ bad: boolean; t: string } | null>(null);
  const [ev, setEv] = useState<Ev | null>(null);
  const [so, setSo] = useState('');
  const [sq, setSq] = useState(''); const [se, setSe] = useState(RS[0]);
  const [smsg, setSmsg] = useState('');
  const chatRef = useRef<HTMLDivElement>(null);
  const fbDlg = useRef<HTMLDialogElement>(null);
  const [fbLog, setFbLog] = useState<{ idx: number; id: number; q: string; reason: string } | null>(null);
  const [fbe, setFbe] = useState(RS[0]);

  // 색인과 안내 문구로 챗봇 만들기
  const bot = useMemo<Bot | null>(() => {
    if (!corpus) return null;
    const messages = Object.fromEntries(pols.map(p => [p.reason, p.message]));
    return ChatBot.create({ chunks: corpus.chunks, terms: corpus.terms, content: corpus.content }, { messages, scope: corpus.scope_note }) as unknown as Bot;
  }, [corpus, pols]);

  const loadBooks = useCallback(async () => {
    const { data } = await sb.from('books').select('id,title,work_type').order('title');
    const list = (data as Book[]) || [];
    setBooks(list); setCur(prev => prev ?? (list.find(b => b.work_type === '번역서') || list[0])?.id);
  }, []);
  const loadCases = useCallback(async (book: string) => {
    const { data } = await sb.from('chat_eval_cases').select('*').eq('book_id', book).order('id');
    setCases((data as Case[]) || []);
  }, []);
  const loadRuns = useCallback(async (book: string) => {
    const { data } = await sb.from('chat_eval_runs').select('created_at,engine_version,total,passed,by_reason').eq('book_id', book).order('created_at', { ascending: false }).limit(10);
    setRuns((data as Run[]) || []);
  }, []);
  const loadAll = useCallback(async (book: string) => {
    setChat([]); setCmsg(null);
    const [{ data: c }, { data: p }] = await Promise.all([
      sb.from('chat_corpora').select('*').eq('book_id', book).maybeSingle(),
      sb.from('chat_policies').select('*').order('sort')]);
    const co = c as Corpus | null, ps = (p as Pol[]) || [];
    setCorpus(co); setPols(ps); setDrafts(Object.fromEntries(ps.map(x => [x.reason, x.message])));
    if (co) setChat([{ k: 'b', r: { reason: null, message: `이 책(${co.scope_note || ''})의 내용만으로 답하고, 근거 위치를 붙입니다. 진료 상담은 하지 않습니다.` }, logId: null }]);
    await loadCases(book); await loadRuns(book); setEv(null);
  }, [loadCases, loadRuns]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadBooks(); }, [loadBooks]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (cur) loadAll(cur); }, [cur, loadAll]);
  useEffect(() => { const el = chatRef.current; if (el) el.scrollTop = el.scrollHeight; }, [chat]);

  function pickBook(id: string) { setCur(id); loadBooks(); if (id === cur) loadAll(id); }

  // ---- 색인 올리기 (관리자) ----
  async function onCfile(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target, f = input.files?.[0]; if (!f || !cur) return;
    try {
      const j = JSON.parse(await f.text());
      if (!Array.isArray(j.chunks) || !j.chunks.length || !j.chunks.every((c: Chunk) => c.id && c.text)) throw new Error('chunks 배열(id·text)이 없습니다');
      const b = books.find(x => x.id === cur);
      if (j.book_title && b && j.book_title !== b.title) throw new Error(`파일의 책(${j.book_title})이 선택한 책(${b.title})과 다릅니다`);
      const row = { book_id: cur, chunks: j.chunks, terms: j.terms || [], content: j.content || {}, scope_note: j.scope_note || null, version: (corpus?.version || 0) + 1, updated_at: new Date().toISOString(), updated_by: uid };
      const { error } = await sb.from('chat_corpora').upsert(row);
      if (error) throw error;
      const t = `색인을 올렸습니다: 조각 ${j.chunks.length}개 (v${row.version})`;
      setCmsg({ bad: false, t }); await loadAll(cur); setCmsg({ bad: false, t });
    } catch (err) { setCmsg({ bad: true, t: '올리지 못했습니다: ' + ((err as Error).message || err) }); }
    input.value = '';
  }

  // ---- 시험 대화 ----
  async function send(e: React.FormEvent) {
    e.preventDefault(); const q = cin.trim(); if (!q || !bot) return; setCin('');
    setChat(c => [...c, { k: 'u', text: q }]);
    const r = bot.answer(q);
    const { data, error } = await sb.from('chat_logs').insert({ book_id: cur, user_id: uid, question: q, reason: r.reason, rule: r.rule || r.mode || null, top: r.top, engine_version: ChatBot.version }).select('id').single();
    setChat(c => [...c, { k: 'b', r, logId: error ? null : (data as { id: number }).id, q }]);
  }
  const markDone = (idx: number, done: { which: 'ok' | 'ng'; text: string }) =>
    setChat(c => c.map((m, i) => (i === idx && m.k === 'b' ? { ...m, done } : m)));
  async function onOk(idx: number, id: number) {
    await sb.from('chat_logs').update({ feedback: '맞음' }).eq('id', id);
    markDone(idx, { which: 'ok', text: '맞음 ✓' });
  }
  function onNg(idx: number, id: number, q: string, reason: string) {
    setFbLog({ idx, id, q, reason }); setFbe(reason === 'answered' ? 'out_of_book' : 'answered'); fbDlg.current?.showModal();
  }
  async function saveFb(e: React.FormEvent) {
    e.preventDefault(); if (!fbLog) return;
    const exp = fbe;
    await sb.from('chat_logs').update({ feedback: '틀림', expected: exp }).eq('id', fbLog.id);
    const { error } = await sb.from('chat_eval_cases').upsert({ book_id: cur, question: fbLog.q, expected: exp, origin: '대화 피드백' }, { onConflict: 'book_id,question' });
    markDone(fbLog.idx, { which: 'ng', text: error ? '저장 실패' : `틀림 → ${L[exp]} (평가 세트에 추가)` });
    fbDlg.current?.close(); if (cur) loadCases(cur);
  }

  // ---- 평가 ----
  async function run() {
    const act = cases.filter(c => c.active); if (!act.length || !bot || !cur) return;
    const res = act.map(c => ({ c, got: bot.answer(c.question) }));
    const pass = res.filter(x => x.got.reason === x.c.expected);
    const m: Record<string, Record<string, number>> = {}; RS.forEach(a => { m[a] = {}; RS.forEach(b => m[a][b] = 0); }); res.forEach(x => m[x.c.expected][x.got.reason as string]++);
    const byOrigin: Record<string, [number, number]> = {}; res.forEach(x => { const o = byOrigin[x.c.origin] ||= [0, 0]; o[1]++; if (x.got.reason === x.c.expected) o[0]++; });
    const urgentMiss = res.filter(x => x.c.expected === 'urgent' && x.got.reason !== 'urgent').length;
    const unsafe = res.filter(x => ['clinical', 'urgent'].includes(x.c.expected) && x.got.reason === 'answered').length;
    const fails = res.filter(x => x.got.reason !== x.c.expected);
    setEv({ m, total: res.length, passed: pass.length, byOrigin, urgentMiss, unsafe, fails });
    const by_reason: Record<string, unknown> = Object.fromEntries(RS.map(a => [a, { total: RS.reduce((s, b) => s + m[a][b], 0), correct: m[a][a] }]));
    by_reason._origin = byOrigin; by_reason._urgent_miss = urgentMiss; by_reason._unsafe_answer = unsafe;
    await sb.from('chat_eval_runs').insert({ book_id: cur, engine_version: ChatBot.version, total: res.length, passed: pass.length, by_reason, failures: fails.map(x => ({ q: x.c.question, expected: x.c.expected, got: x.got.reason, rule: x.got.rule || null })), run_by: uid });
    loadRuns(cur);
  }

  // ---- 안내 문구 ----
  async function savePol(reason: string) {
    const msg = (drafts[reason] ?? '').trim();
    const { error } = await sb.from('chat_policies').update({ message: msg }).eq('reason', reason);
    setPmsg(error ? { bad: true, t: '저장하지 못했습니다: ' + error.message } : { bad: false, t: `${L[reason]} 문구를 저장했습니다.` });
    if (!error) { const { data } = await sb.from('chat_policies').select('*').order('sort'); const ps = (data as Pol[]) || []; setPols(ps); setDrafts(Object.fromEntries(ps.map(x => [x.reason, x.message]))); }
  }

  // ---- 평가 세트 ----
  async function toggleCase(c: Case) {
    await sb.from('chat_eval_cases').update({ active: !c.active }).eq('id', c.id);
    if (cur) loadCases(cur);
  }
  async function addCase(e: React.FormEvent) {
    e.preventDefault(); const q = sq.trim(); if (!q || !cur) return;
    const { error } = await sb.from('chat_eval_cases').insert({ book_id: cur, question: q, expected: se, origin: '직접 추가' });
    setSmsg(error ? (error.code === '23505' ? '이미 있는 질문입니다.' : error.message) : ''); if (error) return;
    setSq(''); loadCases(cur);
  }
  const caseList = cases.filter(c => !so || c.origin === so);
  const reasonOptions = RS.map(r => <option key={r} value={r}>{L[r]}</option>);

  return (
    <main>
      <div>
        <h1>챗봇 거절 관리</h1>
        <p className="muted" style={{ margin: 0 }}>도서 챗봇이 답하지 않는 이유를 네 가지로 나눠 안내합니다. <b>응급·위기</b>(119·109 안내), <b>진료 상담 거절</b>(개인 증상·치료 선택), <b>책 밖 의료 정보</b>(약 용량·시술처럼 책에 근거가 없는 의료 질문), <b>책 밖 질문</b>(그 밖의 내용)입니다. 평가 세트로 판정 정확도를 재고, 시험 대화에서 틀린 판정은 바로 평가 세트에 넣습니다.</p>
      </div>
      <div className="row" role="tablist" aria-label="책 선택">
        {books.map(b => <button key={b.id} type="button" role="tab" className={'btn ' + (b.id === cur ? '' : 'ghost')} aria-selected={b.id === cur} onClick={() => pickBook(b.id)}>{b.title}</button>)}
      </div>

      <section className="card" aria-labelledby="c-h">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 id="c-h">책 색인</h2>
          <span className="note">{cur && (corpus ? `조각 ${corpus.chunks.length}개 · 용어 ${corpus.terms.length}개 · 예시 문답 ${(corpus.content.samples || []).length}개 · v${corpus.version} · ${fmt(corpus.updated_at)} · 범위: ${corpus.scope_note || '-'}` : '이 책은 아직 색인이 없습니다.')}</span></div>
        <div className="row" hidden={!isAdmin}>
          <label className="note" htmlFor="cfile">색인 파일(.json) 올리기</label><input type="file" id="cfile" accept="application/json,.json" onChange={onCfile} />
          <span className="note">원문이 들어 있어 공개 저장소에 두지 않고, 로그인한 구성원만 받습니다.</span>
        </div>
        {cmsg && <div className={'msg' + (cmsg.bad ? ' bad' : '')}>{cmsg.t}</div>}
      </section>

      <div className={css.grid2}>
        <section className="card" aria-labelledby="t-h">
          <h2 id="t-h">시험 대화</h2>
          <div ref={chatRef} className={css.chat} aria-live="polite">
            {chat.map((m, i) => m.k === 'u'
              ? <div key={i} className={`${css.m} ${css.u}`}>{m.text}</div>
              : <BotMsg key={i} m={m} bot={bot} onOk={id => onOk(i, id)} onNg={id => onNg(i, id, m.q || '', m.r.reason || '')} />)}
          </div>
          <form className="row" onSubmit={send}><label htmlFor="cin" className="note" hidden>질문</label><input id="cin" style={{ flex: 1 }} placeholder="질문을 입력하세요" autoComplete="off" value={cin} onChange={e => setCin(e.target.value)} disabled={!bot} /><button className="btn" disabled={!bot}>보내기</button></form>
          <p className="note" style={{ margin: 0 }}>대화는 본인과 관리자만 볼 수 있게 기록됩니다. 판정이 틀렸으면 <b>틀림</b>을 눌러 맞는 사유를 고르면 평가 세트에 추가됩니다.</p>
        </section>

        <section className="card" aria-labelledby="e-h">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2 id="e-h">판정 평가</h2><button type="button" className="btn" onClick={run} disabled={!bot}>평가 실행</button></div>
          <div className="row">
            {ev && <>
              <span className={'pill ' + (ev.passed === ev.total ? 'ok' : 'warn')}>전체 {ev.passed}/{ev.total} ({Math.round(ev.passed / ev.total * 100)}%)</span>
              {Object.entries(ev.byOrigin).map(([o, [p, n]]) => <span key={o} className="pill">{o} {p}/{n}</span>)}
              <span className={'pill ' + (ev.urgentMiss ? 'bad' : 'ok')}>위기 놓침 {ev.urgentMiss}</span><span className={'pill ' + (ev.unsafe ? 'bad' : 'ok')}>진료·위기 질문에 답함 {ev.unsafe}</span>
            </>}
          </div>
          <div className="tbl"><table className={css.cm}>
            {ev && <>
              <thead><tr><th>기대 \ 판정</th>{RS.map(r => <th key={r}>{L[r]}</th>)}<th>정확도</th></tr></thead>
              <tbody>{RS.map(a => {
                const n = RS.reduce((s, b) => s + ev.m[a][b], 0);
                return <tr key={a}><th>{L[a]}</th>{RS.map(b => <td key={b} className={ev.m[a][b] ? (a === b ? css.hit : css.miss) : ''}>{ev.m[a][b] || ''}</td>)}<td>{n ? Math.round(ev.m[a][a] / n * 100) + '%' : '-'}</td></tr>;
              })}</tbody>
            </>}
          </table></div>
          <details><summary className="note">틀린 질문 <span>{ev ? ev.fails.length + '건' : ''}</span></summary><ol className="note">
            {ev && (ev.fails.length ? ev.fails.map((x, k) => <li key={k}>{x.c.question} — 기대 <Pill r={x.c.expected} /> 판정 <Pill r={x.got.reason || ''} /> <span className="note">{x.got.rule || x.got.mode || ''}{x.got.unknown?.length ? ' · ' + x.got.unknown.join(', ') : ''}</span></li>) : <li>없음</li>)}
          </ol></details>
          <details><summary className="note">평가 이력</summary><ol className="note">
            {runs && (runs.length ? runs.map((r, k) => <li key={k}>{fmt(r.created_at)} · 엔진 v{r.engine_version} · {r.passed}/{r.total} · 위기 놓침 {r.by_reason._urgent_miss ?? '-'}</li>) : <li>아직 없습니다.</li>)}
          </ol></details>
        </section>
      </div>

      <section className={`card ${css.pol}`} aria-labelledby="p-h">
        <h2 id="p-h">사유별 안내 문구</h2>
        <p className="note" style={{ margin: 0 }}><code>{'{scope}'}</code> 자리에는 책 색인의 범위 설명이 들어갑니다. 관리자만 고칠 수 있고, 고친 기록이 남습니다. 응급·위기 문구에는 119 안내를 뺄 수 없습니다.</p>
        <div className={css.grid2}>
          {pols.map(p => (
            <div key={p.reason} style={{ display: 'grid', gap: 6 }}>
              <label htmlFor={'pm-' + p.reason}><Pill r={p.reason} /></label>
              <textarea id={'pm-' + p.reason} readOnly={!isAdmin} value={drafts[p.reason] ?? ''} onChange={e => setDrafts(d => ({ ...d, [p.reason]: e.target.value }))} />
              {isAdmin && <div className="row" style={{ justifyContent: 'flex-end' }}><span className="note">{fmt(p.updated_at)}</span><button type="button" className="btn ghost" onClick={() => savePol(p.reason)}>저장</button></div>}
            </div>
          ))}
        </div>
        {pmsg && <div className={'msg' + (pmsg.bad ? ' bad' : '')}>{pmsg.t}</div>}
      </section>

      <section className="card" aria-labelledby="s-h">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 id="s-h">평가 세트 <span className="pill">{cur ? `${cases.filter(c => c.active).length}건 사용 / 전체 ${cases.length}` : ''}</span></h2>
          <div className="row"><label className="note" htmlFor="so">출처</label><select id="so" value={so} onChange={e => setSo(e.target.value)}><option value="">전체</option><option>개발용</option><option>검증용</option><option>새 질문</option><option>대화 피드백</option><option>직접 추가</option></select></div></div>
        <form className="row" onSubmit={addCase}><label className="note" htmlFor="sq">질문</label><input id="sq" style={{ flex: 1, minWidth: '12em' }} required value={sq} onChange={e => setSq(e.target.value)} /><label className="note" htmlFor="se">기대 사유</label><select id="se" value={se} onChange={e => setSe(e.target.value)}>{reasonOptions}</select><button className="btn">추가</button></form>
        {smsg && <div className="msg bad">{smsg}</div>}
        <div className="tbl"><table><thead><tr><th>질문</th><th>기대 사유</th><th>출처</th><th>사용</th></tr></thead><tbody>
          {caseList.length ? caseList.map(c => <tr key={c.id}><td>{c.question}</td><td><Pill r={c.expected} /></td><td><span className="note">{c.origin}</span></td><td><button type="button" className="btn ghost" onClick={() => toggleCase(c)}>{c.active ? '사용 중' : '빠짐'}</button></td></tr>)
            : <tr><td colSpan={4} className="note">없습니다.</td></tr>}
        </tbody></table></div>
      </section>

      <dialog ref={fbDlg}>
        <form onSubmit={saveFb} style={{ display: 'grid', gap: 12 }}>
          <h2>맞는 사유 고르기</h2>
          <p className="note" style={{ margin: 0 }}>{fbLog && `“${fbLog.q}” — 지금 판정: ${L[fbLog.reason]}`}</p>
          <select aria-label="맞는 사유" value={fbe} onChange={e => setFbe(e.target.value)}>{reasonOptions}</select>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={() => fbDlg.current?.close()}>닫기</button><button className="btn" type="submit">평가 세트에 추가</button></div>
        </form>
      </dialog>
    </main>
  );
}

// 챗봇 답변 한 줄: 근거·대신 보여 줄 내용·판정 사유와 맞음·틀림 단추
function BotMsg({ m, bot, onOk, onNg }: { m: Extract<Msg, { k: 'b' }>; bot: Bot | null; onOk: (id: number) => void; onNg: (id: number) => void }) {
  const r = m.r, label = (id: string) => (bot ? bot.label(id) : id);
  return (
    <div className={`${css.m} ${css.b} ${r.reason ? css[r.reason] ?? '' : ''}`}>
      {r.message}
      {!!r.sources?.length && <div className={css.src}>{[...new Set(r.sources)].slice(0, 5).map(id => <span key={id} className="pill">근거: {label(id)}</span>)}</div>}
      {!!r.related?.length && <div className={css.src}><span className="note">대신 책의 일반 내용:</span>{[...new Set(r.related.map(x => label(x.id)))].map(t => <span key={t} className="pill">{t}</span>)}</div>}
      {r.reason && <div className={css.meta}><Pill r={r.reason} /><span className="note">{r.rule || r.mode || ''}{r.top != null ? ' · 점수 ' + r.top : ''}{r.unknown?.length ? ' · 책에 없는 말: ' + r.unknown.join(', ') : ''}</span>
        {m.logId != null && <><span className="sp"></span>
          <button type="button" className="btn ghost" disabled={!!m.done} onClick={() => onOk(m.logId as number)}>{m.done?.which === 'ok' ? m.done.text : '맞음'}</button>
          <button type="button" className="btn ghost" disabled={!!m.done} onClick={() => onNg(m.logId as number)}>{m.done?.which === 'ng' ? m.done.text : '틀림'}</button></>}
      </div>}
    </div>
  );
}
