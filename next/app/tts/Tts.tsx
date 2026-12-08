'use client';
// TTS 비교: 같은 낭독 원고를 여러 음성(기기 음성·녹음 파일)으로 듣고 4개 항목 청취 평가, 낭독문 수정, 발음 사전, 후보 결정. 기존 tts.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { Narrate } from '@/lib/engine/narrate';
import css from './tts.module.css';

type Book = { id: string; title: string };
type Seg = { id: number; book_id: string; seq: number; kind: string; seg_id: string; voice_note: string | null; display_text: string; narration_override: string | null };
type Cand = { id: number; name: string; engine: string; voice_key: string | null; provider: string | null; cost_note: string | null; status: string; decision_note: string | null };
type Lex = { kind: string; src: string; say: string; note: string | null };
type Crit = 'pronunciation' | 'terms' | 'naturalness' | 'pacing';
type Rating = { candidate_id: number; segment_id: number; rater: string; misread: string | null; note: string | null } & Record<Crit, number>;
type Rec = { id: number; candidate_id: number; segment_id: number; storage_path: string };

const CRIT: [Crit, string][] = [['pronunciation', '발음 정확도'], ['terms', '의학용어·약어'], ['naturalness', '자연스러움·억양'], ['pacing', '속도·쉼']];
const DEVICE = '기기 음성';
const avg = (a: number[]) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const f1 = (v: number | null) => v == null ? '-' : v.toFixed(1);
const narrationOf = (s: Seg, lex: Lex[]) => s.narration_override || Narrate.narrate(s.display_text, lex);
const koVoices = () => (typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis.getVoices() : []).filter(v => /^ko/i.test(v.lang));
const filterRatings = (rs: Rating[], segs: Seg[]) => rs.filter(r => segs.some(s => s.id === r.segment_id));

export function Tts() {
  const { session, profile } = useAuth();
  const uid = session?.user.id ?? null;
  const isAdmin = profile?.role === 'admin';
  const [books, setBooks] = useState<Book[] | null>(null);
  const [cur, setCur] = useState<string | undefined>(undefined);
  const [segs, setSegs] = useState<Seg[]>([]);
  const [cands, setCands] = useState<Cand[]>([]);
  const [lex, setLex] = useState<Lex[]>([]);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [recs, setRecs] = useState<Rec[]>([]);
  const [segId, setSegId] = useState<number | null>(null);
  const [candId, setCandId] = useState<number | null>(null);
  const candRef = useRef<number | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const [speechOk, setSpeechOk] = useState(true);
  const [ready, setReady] = useState(false);
  const [rate, setRate] = useState('1');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // 낭독문·평가 입력
  const [narr, setNarr] = useState(''); const [nmsg, setNmsg] = useState('');
  const [scores, setScores] = useState<Partial<Record<Crit, number>>>({});
  const [misread, setMisread] = useState(''); const [enote, setEnote] = useState(''); const [emsg, setEmsg] = useState('');
  // 발음 사전
  const [xk, setXk] = useState('약어'); const [xs, setXs] = useState(''); const [xy, setXy] = useState(''); const [xmsg, setXmsg] = useState('');
  const xsRef = useRef<HTMLInputElement>(null);
  // 결정 대화상자
  const dlg = useRef<HTMLDialogElement>(null);
  const [deciding, setDeciding] = useState<Cand | null>(null);
  const [ds, setDs] = useState('후보'); const [dn, setDn] = useState(''); const [dmsg, setDmsg] = useState('');

  const seg = segs.find(s => s.id === segId);
  const cand = cands.find(c => c.id === candId);
  const pickCand = (id: number | null) => { candRef.current = id; setCandId(id); };

  // 화면 갱신 함수(기존 renderSeg·renderEval의 입력칸 채우기)
  function showSeg(s: Seg | undefined, l: Lex[]) {
    if (!s) return;
    setNarr(narrationOf(s, l)); setNmsg(s.narration_override ? '수정한 낭독문' : '자동 생성');
  }
  function showEval(c: Cand | undefined, s: Seg | undefined, rs: Rating[]) {
    const mine = rs.find(r => r.candidate_id === c?.id && r.segment_id === s?.id && r.rater === uid);
    setScores(mine ? Object.fromEntries(CRIT.map(([k]) => [k, mine[k]])) : {});
    setMisread(mine?.misread || ''); setEnote(mine?.note || ''); setEmsg(mine ? '내 평가를 불러왔습니다. 고쳐서 다시 저장할 수 있습니다.' : '');
  }

  const loadBooks = useCallback(async () => {
    const { data } = await sb.from('books').select('id,title').order('title');
    const { data: s } = await sb.from('tts_segments').select('book_id');
    const has = new Set((s || []).map(x => x.book_id));
    const list = ((data as Book[]) || []).filter(b => has.has(b.id));
    setBooks(list); setCur(prev => prev ?? list[0]?.id);
  }, []);

  // 이 기기의 한국어 음성을 후보로 등록(기존과 같이 화면을 열 때 tts_candidates에 추가)
  async function registerVoices(cs: Cand[]) {
    const vs = voicesRef.current;
    const known = new Set(cs.filter(c => c.engine === DEVICE).map(c => c.voice_key));
    const add = vs.filter(v => !known.has(v.name)).map(v => ({ name: v.name, engine: DEVICE, voice_key: v.name, provider: v.localService ? '기기 내장' : '온라인(브라우저 제공)', cost_note: v.localService ? '추가 비용 없음(이 기기)' : '브라우저가 제공하는 온라인 음성. 출판물 제작에 쓸 수 있는지 약관 확인 필요' }));
    if (add.length) { await sb.from('tts_candidates').insert(add); }
  }

  async function loadAll(book: string, alive: () => boolean) {
    const [a, b, c, d] = await Promise.all([
      sb.from('tts_segments').select('*').eq('book_id', book).order('seq'),
      sb.from('tts_candidates').select('*').order('id'),
      sb.from('tts_lexicon').select('*').order('kind').order('src'),
      sb.from('tts_ratings').select('*')]);
    const sg = (a.data as Seg[]) || [], lx = (c.data as Lex[]) || [];
    let cs = (b.data as Cand[]) || [];
    const rs = filterRatings((d.data as Rating[]) || [], sg);
    await registerVoices(cs);
    const vs = voicesRef.current;
    if (vs.length && cs.filter(x => x.engine === DEVICE).length < vs.length) { const { data } = await sb.from('tts_candidates').select('*').order('id'); cs = (data as Cand[]) || cs; }
    const { data: r } = await sb.from('tts_recordings').select('*').in('segment_id', sg.map(s => s.id));
    if (!alive()) return;
    const s0 = sg[0];
    const c0 = candRef.current != null ? cs.find(x => x.id === candRef.current) : cs.find(x => x.engine === DEVICE && vs.some(v => v.name === x.voice_key)) || cs[0];
    setSegs(sg); setCands(cs); setLex(lx); setRatings(rs); setRecs((r as Rec[]) || []);
    setSegId(s0?.id ?? null); if (candRef.current == null) pickCand(c0?.id ?? null);
    showSeg(s0, lx); showEval(c0, s0, rs);
  }

  // 처음: 음성 목록을 기다린 뒤(최대 1.5초) 책 불러오기. 화면을 떠나면 재생을 멈춤
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined;
    const ss = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    (async () => {
      let v = koVoices();
      if (ss && !v.length) await new Promise<void>(r => { ss.onvoiceschanged = () => { v = koVoices(); r(); }; timer = setTimeout(r, 1500); });
      if (!alive) return;
      voicesRef.current = v; setVoices(v); setSpeechOk(!!ss); setReady(true);
      await loadBooks();
    })();
    return () => {
      alive = false; if (timer) clearTimeout(timer);
      if (ss) { ss.onvoiceschanged = null; ss.cancel(); }
      audioRef.current?.pause(); audioRef.current = null;
    };
  }, [loadBooks]);

  useEffect(() => {
    if (!cur || !ready) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadAll(cur, () => alive);
    return () => { alive = false; };
    // loadAll은 화면 상태를 바꾸는 함수라 책이 바뀔 때만 다시 부름
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, ready]);

  function pickBook(id: string) {
    setSegId(null);
    if (id === cur) loadAll(id, () => true); else setCur(id);
    loadBooks();
  }

  // ---------- 재생 ----------
  function speak(c: Cand, text: string) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); const v = voices.find(x => x.name === c.voice_key);
    if (v) { u.voice = v; u.lang = v.lang; } u.rate = +rate; speechSynthesis.speak(u);
  }
  async function playRec(r: Rec) {
    const { data, error } = await sb.storage.from('tts-audio').createSignedUrl(r.storage_path, 600);
    if (error) { alert('녹음을 열지 못했습니다: ' + error.message); return; }
    audioRef.current?.pause(); const a = new Audio(data.signedUrl); audioRef.current = a; a.playbackRate = +rate; a.play();
  }
  function stop() { window.speechSynthesis?.cancel(); audioRef.current?.pause(); }
  function onRate(v: string) { setRate(v); if (audioRef.current) audioRef.current.playbackRate = +v; }

  function clickSeg(s: Seg) { setSegId(s.id); window.speechSynthesis?.cancel(); showSeg(s, lex); showEval(cand, s, ratings); }
  function clickPlay(c: Cand) {
    // 기존과 같이 듣기를 누르면 낭독문 칸을 저장된(또는 자동 생성) 낭독문으로 되돌린 뒤 읽음
    pickCand(c.id); showEval(c, seg, ratings);
    const text = seg ? narrationOf(seg, lex) : narr; showSeg(seg, lex); speak(c, text);
  }
  function clickPick(c: Cand) { pickCand(c.id); showSeg(seg, lex); showEval(c, seg, ratings); }
  function openDecide(c: Cand) { setDeciding(c); setDs(c.status); setDn(c.decision_note || ''); setDmsg(''); dlg.current?.showModal(); }

  async function upload(e: React.ChangeEvent<HTMLInputElement>, c: Cand) {
    const f = e.target.files?.[0]; if (!f || !seg || !cur) return;
    const ext = (f.name.split('.').pop() || 'mp3').toLowerCase();
    const path = `${cur}/${c.id}/${seg.seg_id}.${ext}`;
    const { error } = await sb.storage.from('tts-audio').upload(path, f, { upsert: true, contentType: f.type || 'audio/mpeg' });
    if (error) { alert('올리지 못했습니다: ' + error.message); return; }
    await sb.from('tts_recordings').upsert({ candidate_id: c.id, segment_id: seg.id, storage_path: path, uploaded_by: uid, uploaded_at: new Date().toISOString() }, { onConflict: 'candidate_id,segment_id' });
    const { data } = await sb.from('tts_recordings').select('*').in('segment_id', segs.map(s => s.id)); setRecs((data as Rec[]) || []); showSeg(seg, lex);
  }

  // ---------- 낭독문 저장 ----------
  async function saveN() {
    if (!seg) return;
    const v = narr.trim(); const auto = Narrate.narrate(seg.display_text, lex);
    const ov = v && v !== auto ? v : null;
    const { error } = await sb.from('tts_segments').update({ narration_override: ov }).eq('id', seg.id);
    setNmsg(error ? '저장 실패: ' + error.message : (ov ? '수정한 낭독문을 저장했습니다' : '자동 생성과 같아 따로 저장하지 않았습니다'));
    if (!error) setSegs(list => list.map(s => (s.id === seg.id ? { ...s, narration_override: ov } : s)));
  }
  async function resetN() {
    if (!seg) return;
    await sb.from('tts_segments').update({ narration_override: null }).eq('id', seg.id);
    const ns = { ...seg, narration_override: null };
    setSegs(list => list.map(s => (s.id === seg.id ? ns : s))); showSeg(ns, lex);
  }

  // ---------- 평가 저장 ----------
  async function saveEval(e: React.FormEvent) {
    e.preventDefault(); if (!cand || !seg) return;
    const row: Record<string, unknown> = { candidate_id: cand.id, segment_id: seg.id, rater: uid, misread: misread.trim() || null, note: enote.trim() || null, rate: +rate, created_at: new Date().toISOString() };
    for (const [k] of CRIT) { const c = scores[k]; if (!c) { setEmsg('네 항목 모두 점수를 골라 주세요.'); return; } row[k] = c; }
    const { error } = await sb.from('tts_ratings').upsert(row, { onConflict: 'candidate_id,segment_id,rater' });
    setEmsg(error ? '저장 실패: ' + error.message : '저장했습니다.' + (row.misread ? ' 잘못 읽은 말은 아래 발음 사전에 추가해 주세요.' : ''));
    if (!error) { const { data } = await sb.from('tts_ratings').select('*'); setRatings(filterRatings((data as Rating[]) || [], segs)); if (row.misread) xsRef.current?.focus(); }
  }

  // ---------- 발음 사전 추가 ----------
  async function addLex(e: React.FormEvent) {
    e.preventDefault(); const row = { kind: xk, src: xs.trim(), say: xy.trim() };
    const { error } = await sb.from('tts_lexicon').insert(row);
    setXmsg(error ? (error.code === '23505' ? '이미 있는 표기입니다.' : error.message) : `추가했습니다. 낭독문에 바로 반영됩니다.`);
    if (!error) { setXs(''); setXy(''); const { data } = await sb.from('tts_lexicon').select('*').order('kind').order('src'); const lx = (data as Lex[]) || []; setLex(lx); showSeg(seg, lx); }
  }

  // ---------- 결정 ----------
  async function saveDecide(e: React.FormEvent) {
    e.preventDefault(); if (!deciding) return;
    const { error } = await sb.from('tts_candidates').update({ status: ds, decision_note: dn.trim() || null }).eq('id', deciding.id);
    if (error) { setDmsg(error.message); return; }
    dlg.current?.close(); const { data } = await sb.from('tts_candidates').select('*').order('id'); const cs = (data as Cand[]) || [];
    setCands(cs); showSeg(seg, lex); showEval(cs.find(c => c.id === candId), seg, ratings);
  }

  const order: Record<string, number> = { '채택': 0, '후보': 1, '준비 필요': 2, '제외': 3 };
  const evalDisabled = !cand || cand.engine === '상용 API';

  return (
    <main>
      <div>
        <h1>TTS 비교</h1>
        <p className="muted" style={{ margin: 0 }}>같은 낭독 원고를 여러 음성으로 들어 보고 <b>발음·의학용어·자연스러움·속도</b>를 1~5점으로 평가합니다. 낭독문은 원문에서 자동으로 만듭니다(인용번호·영문 병기 빼기, 그림·표 번호 읽기, 발음 사전 적용). 잘못 읽은 말은 바로 발음 사전에 넣습니다. 상용 음성은 계약과 API 키가 생기면 녹음 파일로 올려 같은 방식으로 비교합니다.</p>
      </div>
      <div className="row" role="tablist" aria-label="책 선택">
        {books && (books.length
          ? books.map(b => <button key={b.id} type="button" role="tab" className={'btn ' + (b.id === cur ? '' : 'ghost')} aria-selected={b.id === cur} onClick={() => pickBook(b.id)}>{b.title}</button>)
          : <p className="note">낭독 구간이 등록된 책이 없습니다.</p>)}
      </div>

      <section className="card" aria-labelledby="r-h">
        <h2 id="r-h">후보별 결과</h2>
        <div className="tbl"><table><thead><tr><th>후보</th><th>방식</th><th>상태</th><th>발음</th><th>의학용어</th><th>자연스러움</th><th>속도·쉼</th><th>평균</th><th>평가</th><th></th></tr></thead><tbody>
          {[...cands].sort((a, b) => order[a.status] - order[b.status] || a.id - b.id).map(c => {
            const rs = ratings.filter(r => r.candidate_id === c.id);
            const m = CRIT.map(([k]) => avg(rs.map(r => r[k]))); const all = avg(m.filter((x): x is number => x != null));
            const raters = new Set(rs.map(r => r.rater)).size;
            const here = c.engine !== DEVICE || voices.some(v => v.name === c.voice_key);
            return (
              <tr key={c.id}>
                <td><b>{c.name}</b><br /><span className="note">{c.provider || ''}{c.engine === DEVICE && !here ? ' · 이 기기에 없음' : ''}</span>{c.decision_note && <><br /><span className="note">{c.decision_note}</span></>}</td>
                <td><span className="pill">{c.engine}</span></td>
                <td><span className={'pill ' + (c.status === '채택' ? 'ok' : c.status === '제외' ? 'bad' : c.status === '준비 필요' ? 'warn' : '')}>{c.status}</span></td>
                {m.map((v, k) => <td key={k}>{f1(v)}</td>)}
                <td>{all == null ? '-' : <><span className={css.bar} style={{ width: `${all * 12}px` }}></span> <b>{f1(all)}</b></>}</td>
                <td><span className="note">{rs.length}건 · {raters}명</span></td>
                <td>{isAdmin && <button type="button" className="btn ghost" onClick={() => openDecide(c)}>결정</button>}</td>
              </tr>
            );
          })}
        </tbody></table></div>
        <p className="note" style={{ margin: 0 }}>{ready && cur && (speechOk ? `이 기기·브라우저의 한국어 음성 ${voices.length}개: ${voices.map(v => v.name + (v.localService ? '' : ' (온라인)')).join(', ') || '없음'}. 다른 기기에서 열면 그 기기의 음성이 후보로 추가됩니다.` : '이 브라우저는 음성 합성을 지원하지 않습니다.')}</p>
      </section>

      <div className={css.grid2}>
        <section className="card" aria-labelledby="s-h">
          <h2 id="s-h">낭독 구간</h2>
          <div className={css.segs}>
            {segs.map(s => {
              const n = ratings.filter(r => r.segment_id === s.id).length;
              return (
                <button key={s.id} type="button" className={css.seg} aria-current={s.id === seg?.id} onClick={() => clickSeg(s)}>
                  <span className="pill">{s.seq}</span><span style={{ flex: 1 }}><b>{s.kind}</b> <span className="note">{s.seg_id}{s.voice_note ? ' · ' + s.voice_note : ''}</span></span><span className="note">평가 {n}</span>{s.narration_override && <span className="pill warn">낭독문 수정</span>}
                </button>
              );
            })}
          </div>
        </section>
        <section className="card" aria-labelledby="l-h">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2 id="l-h">듣기</h2>
            <div className="row"><label className="note" htmlFor="rate">속도</label><input type="range" id="rate" min="0.7" max="1.3" step="0.05" value={rate} onChange={e => onRate(e.target.value)} style={{ width: '8em' }} /><span className="note">{(+rate).toFixed(2)}</span><button className="btn ghost" type="button" onClick={stop}>멈춤</button></div></div>
          <details><summary className="note">화면 표시 원문</summary><div className={css.txt}>{seg?.display_text}</div></details>
          <label className="note" htmlFor="narr">낭독문 (자동 생성 · 고치면 이 구간에 저장)</label>
          <textarea id="narr" style={{ minHeight: 120 }} value={narr} onChange={e => setNarr(e.target.value)} />
          <div className="row"><button className="btn ghost" type="button" onClick={saveN}>낭독문 저장</button><button className="btn ghost" type="button" onClick={resetN}>자동 생성으로 되돌리기</button><span className="note">{nmsg}</span></div>
          <div className={css.cands}>
            {seg && cands.filter(c => c.status !== '제외').map(c => {
              let act: React.ReactNode;
              if (c.engine === DEVICE) act = voices.some(v => v.name === c.voice_key) ? <button type="button" className="btn ghost" onClick={() => clickPlay(c)}>▶ 듣기</button> : <span className="note">이 기기에 없는 음성</span>;
              else if (c.engine === '녹음 파일') {
                const r = recs.find(x => x.candidate_id === c.id && x.segment_id === seg.id);
                act = <>{r ? <button type="button" className="btn ghost" onClick={() => playRec(r)}>▶ 녹음 듣기</button> : <span className="note">녹음 없음</span>} <label className="note">올리기 <input type="file" accept="audio/*" style={{ width: '12em' }} onChange={e => upload(e, c)} /></label></>;
              } else act = <span className="note">계약·API 키가 생기면 생성 음성을 녹음 파일로 올려 비교</span>;
              const sel = c.id === cand?.id;
              return (
                <div key={c.id} className={`${css.cand} ${sel ? css.sel : ''}`}>
                  <b style={{ flex: 1, minWidth: '10em' }}>{c.name}</b>{act}
                  <button type="button" className={'btn ' + (sel ? '' : 'ghost')} onClick={() => clickPick(c)} disabled={c.engine === '상용 API'}>평가 대상</button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <section className="card" aria-labelledby="e-h">
        <h2 id="e-h">청취 평가 <span className="note">{cand && seg ? `— ${cand.name} · ${seg.seq}. ${seg.kind}` : ''}</span></h2>
        <form onSubmit={saveEval} style={{ display: 'grid', gap: 10 }}>
          <div className={css.scores}>
            {CRIT.map(([k, l]) => (
              <span key={k} style={{ display: 'contents' }}>
                <span className="note">{l}</span>
                {[1, 2, 3, 4, 5].map(n => <label key={n}><input type="radio" name={k} value={n} required checked={scores[k] === n} onChange={() => setScores(s => ({ ...s, [k]: n }))} /> {n}</label>)}
              </span>
            ))}
          </div>
          <div className="form">
            <label htmlFor="misread">잘못 읽은 말</label><input id="misread" placeholder="예: HADS를 '하드스'로 읽음" value={misread} onChange={e => setMisread(e.target.value)} />
            <label htmlFor="enote">메모</label><input id="enote" value={enote} onChange={e => setEnote(e.target.value)} />
          </div>
          <div className="row"><button className="btn" disabled={evalDisabled}>평가 저장</button><span className="note">{emsg}</span></div>
        </form>
      </section>

      <section className="card" aria-labelledby="x-h">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 id="x-h">발음 사전 <span className="pill">{lex.length}</span></h2></div>
        <form className="row" onSubmit={addLex}><label className="note" htmlFor="xk">종류</label><select id="xk" value={xk} onChange={e => setXk(e.target.value)}><option>약어</option><option>용어</option><option>기호</option></select>
          <label className="note" htmlFor="xs">표기</label><input id="xs" ref={xsRef} required style={{ width: '9em' }} value={xs} onChange={e => setXs(e.target.value)} /><label className="note" htmlFor="xy">읽기</label><input id="xy" required style={{ width: '12em' }} value={xy} onChange={e => setXy(e.target.value)} />
          <button className="btn">추가</button><span className="note">{xmsg}</span></form>
        <div className="tbl"><table><thead><tr><th>종류</th><th>표기</th><th>읽기</th><th>메모</th></tr></thead><tbody>
          {lex.map((e, k) => <tr key={k}><td>{e.kind}</td><td><code>{e.src}</code></td><td>{e.say}</td><td className="note">{e.note || ''}</td></tr>)}
        </tbody></table></div>
      </section>

      <dialog ref={dlg}>
        <form onSubmit={saveDecide} style={{ display: 'grid', gap: 12 }}>
          <h2>{deciding?.name ?? '결정'}</h2>
          <select aria-label="상태" value={ds} onChange={e => setDs(e.target.value)}><option>후보</option><option>준비 필요</option><option>채택</option><option>제외</option></select>
          <label className="note" htmlFor="dn">이유 (채택·제외는 필수)</label><textarea id="dn" style={{ minHeight: 80 }} value={dn} onChange={e => setDn(e.target.value)} />
          {dmsg && <div className="msg bad">{dmsg}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={() => dlg.current?.close()}>닫기</button><button className="btn" type="submit">저장</button></div>
        </form>
      </dialog>
    </main>
  );
}
