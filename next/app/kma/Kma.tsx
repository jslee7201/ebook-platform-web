'use client';
// KMA 용어 대조: 공용 용어집 한글 용어를 대한의사협회 의학용어집과 용어마다 대조·기록, 표준어로 바꾸기, 허락 자료 가져오기(관리자). 기존 kma.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import css from './kma.module.css';

type Term = { id: number; ko: string; en: string | null; prev_ko: string | null; kma: boolean | null; source: string | null; status: string };
type Check = { id: number; term_id: number; query_en: string | null; kma_ko: string | null; result: string; note: string | null; method: string | null; checked_at: string };

const RESULTS = ['일치', '불일치', 'KMA 없음', '보류'];

export function Kma() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [terms, setTerms] = useState<Term[]>([]);
  const [last, setLast] = useState<Record<number, Check>>({});
  const [srcs, setSrcs] = useState<string[] | null>(null);
  const [src, setSrc] = useState('');
  const [flt, setFlt] = useState('todo');
  const [kos, setKos] = useState<Record<number, string>>({});     // 입력 중인 KMA 표준 한글(없으면 기록된 값)
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [m, setM] = useState<{ t: string; bad?: boolean } | null>(null);
  const mt = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [lic, setLic] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [imsg, setImsg] = useState('');

  function msg(t: string, bad?: boolean) { setM({ t, bad }); clearTimeout(mt.current); mt.current = setTimeout(() => setM(null), 4000); }

  const loadAll = useCallback(async () => {
    const all: Term[] = [];
    for (let f = 0; ; f += 1000) { const { data } = await sb.from('glossary_terms').select('id,ko,en,prev_ko,kma,source,status').order('ko').range(f, f + 999); all.push(...((data as Term[]) || [])); if (!data || data.length < 1000) break; }
    const ts = all.filter(t => t.status !== '사용 금지');
    const ch: Check[] = [];
    for (let f = 0; ; f += 1000) { const { data } = await sb.from('kma_checks').select('*').order('checked_at').range(f, f + 999); ch.push(...((data as Check[]) || [])); if (!data || data.length < 1000) break; }
    const l: Record<number, Check> = {}; ch.forEach(c => l[c.term_id] = c);
    setTerms(ts); setLast(l);
    // 출처 목록은 처음 한 번만 채움
    setSrcs(prev => prev ?? [...new Set(ts.map(t => t.source).filter(Boolean))] as string[]);
  }, []);

  // 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadAll(); }, [loadAll]);
  useEffect(() => () => clearTimeout(mt.current), []);

  const koOf = (id: number) => kos[id] ?? last[id]?.kma_ko ?? '';

  async function record(id: number, result: string) {
    const t = terms.find(x => x.id === id); if (!t) return;
    const kko = koOf(id).trim(), note = (notes[id] || '').trim() || null;
    if (result === '불일치' && !kko) return msg('불일치일 때는 KMA 표준 한글을 적어 주세요.', true);
    const { data, error } = await sb.from('kma_checks').insert({ term_id: id, query_en: t.en, kma_ko: kko || (result === '일치' ? t.ko : null), result, note }).select().single();
    if (error) return msg('기록하지 못했습니다: ' + error.message, true);
    setLast(l => ({ ...l, [id]: data as Check }));
    setKos(k => { const n = { ...k }; delete n[id]; return n; }); setNotes(k => { const n = { ...k }; delete n[id]; return n; });
    msg(`'${t.ko}' ${result}로 기록했습니다.`);
  }

  async function find(q: string) {
    try { await navigator.clipboard.writeText(q); msg(`'${q}'를 복사했습니다. KMA 검색 칸에 붙여 넣으세요.`); } catch { msg(`검색할 영문: ${q}`); }
    window.open('https://term.kma.org/', 'kma', 'noopener');
  }

  async function adopt(t: Term) {
    const k = last[t.id]; if (!k?.kma_ko) return;
    const kko = k.kma_ko;
    const prev = [t.ko, ...(t.prev_ko || '').split(/[,，]/).map(s => s.trim()).filter(s => s && s !== kko)].filter((v, i, s) => s.indexOf(v) === i).join(', ');
    const { error } = await sb.from('glossary_terms').update({ ko: kko, prev_ko: prev, kma: true }).eq('id', t.id);
    if (error) return msg(error.message, true);
    setTerms(ts => ts.map(x => (x.id === t.id ? { ...x, ko: kko, prev_ko: prev } : x)));
    await sb.from('kma_checks').insert({ term_id: t.id, query_en: t.en, kma_ko: kko, result: '일치', note: '표준어로 바꿈' }).select().single().then(({ data }) => { if (data) setLast(l => ({ ...l, [t.id]: data as Check })); });
    msg(`'${prev.split(',')[0]}' → '${kko}'로 바꿨습니다.`);
  }

  async function doImport() {
    const l = lic.trim(); if (!l) return setImsg('허락 근거를 적어야 가져올 수 있습니다.');
    if (!file) return;
    const rows = (await file.text()).split(/\r?\n/).map(x => x.split(',').map(s => s.trim().replace(/^"|"$/g, ''))).filter(r => r.length >= 2 && r[0] && r[1] && !/^(en|영문)$/i.test(r[0]));
    for (let i = 0; i < rows.length; i += 500) { const { error } = await sb.from('kma_reference').insert(rows.slice(i, i + 500).map(r => ({ en: r[0], ko: r[1], edition: r[2] || null, license_note: l }))); if (error) return setImsg(error.message); }
    setImsg(`${rows.length}개를 가져왔습니다.`);
  }
  async function autoMatch() {
    const { data, error } = await sb.rpc('kma_auto_match');
    setImsg(error ? error.message : `자동 대조: 일치 ${data.match}, 불일치 ${data.diff}`); loadAll();
  }

  // 진행 상황
  const n = terms.length, c: Record<string, number> = { '일치': 0, '불일치': 0, 'KMA 없음': 0, '보류': 0 };
  terms.forEach(t => { const r = last[t.id]?.result; if (r) c[r]++; });
  const done = c['일치'] + c['불일치'] + c['KMA 없음'];
  const diffs = terms.filter(t => last[t.id]?.result === '불일치');
  const list = terms.filter(t => (!src || t.source === src) && (flt === 'all' || (flt === 'todo' && !last[t.id]) || (flt === 'hold' && last[t.id]?.result === '보류')));
  const pct = (v: number) => `${v / n * 100}%`;

  return (
    <main>
      <div>
        <h1>KMA 용어 대조</h1>
        <p className="muted" style={{ margin: 0 }}>공용 용어집의 한글 용어를 대한의사협회 의학용어집(제6.1판)과 대조합니다. KMA 용어집은 저작권이 있어 통째로 복사하지 않습니다. 편집자가 용어마다 <a href="https://term.kma.org" target="_blank" rel="noopener">KMA 의학용어 검색</a>에서 찾아본 결과를 기록하고, 출판사가 사용 허락을 받은 자료가 있으면 그때만 가져와 자동 대조합니다.</p>
      </div>

      <section className="card" aria-labelledby="p-h">
        <h2 id="p-h">진행 상황</h2>
        <div className={css.prog} aria-hidden="true">
          <i style={{ width: pct(c['일치']), background: 'var(--ok)' }} />
          <i style={{ width: pct(c['불일치']), background: 'var(--bad)' }} />
          <i style={{ width: pct(c['KMA 없음']), background: 'var(--muted)' }} />
          <i style={{ width: pct(c['보류']), background: 'var(--warn)' }} />
        </div>
        <div className="row">
          <span className="pill">전체 {n}</span><span className="pill ok">일치 {c['일치']}</span><span className="pill bad">불일치 {c['불일치']}</span><span className="pill">KMA 없음 {c['KMA 없음']}</span><span className="pill warn">보류 {c['보류']}</span><span className="pill">미확인 {n - done - c['보류']}</span>
        </div>
      </section>

      <section className="card" aria-labelledby="d-h">
        <h2 id="d-h">KMA와 다른 용어 <span className="pill">{diffs.length}</span></h2>
        <p className="note" style={{ margin: 0 }}>확인 결과 KMA 표준과 다른 용어입니다. &quot;표준어로 바꾸기&quot;를 누르면 용어집의 한글을 KMA 표준으로 바꾸고, 지금 한글은 옛 용어로 옮깁니다(공용 용어집 기록에 남음).</p>
        <div className="tbl">
          <table>
            <thead><tr><th>용어집 한글</th><th>영문</th><th>KMA 표준</th><th>확인</th><th></th></tr></thead>
            <tbody>
              {diffs.length ? diffs.map(t => { const k = last[t.id]; return (
                <tr key={t.id}>
                  <td>{t.ko}</td><td>{t.en}</td><td><b>{k.kma_ko}</b></td>
                  <td className="note">{new Date(k.checked_at).toLocaleDateString('ko-KR')} · {k.method}{k.note ? ' · ' + k.note : ''}</td>
                  <td>{k.kma_ko && k.kma_ko !== t.ko ? <button className="btn ghost" type="button" onClick={() => adopt(t)}>표준어로 바꾸기</button> : <span className="note">반영됨</span>}</td>
                </tr>
              ); }) : <tr><td colSpan={5} className="note">없습니다.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="t-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="t-h">대조할 용어 <span className="pill">{list.length}</span></h2>
          <div className="row">
            <label className="note" htmlFor="src">출처</label>
            <select id="src" value={src} onChange={e => setSrc(e.target.value)}><option value="">전체</option>{(srcs || []).map(s => <option key={s}>{s}</option>)}</select>
            <label className="note" htmlFor="flt">보기</label>
            <select id="flt" value={flt} onChange={e => setFlt(e.target.value)}><option value="todo">미확인만</option><option value="hold">보류만</option><option value="all">전체</option></select>
          </div>
        </div>
        <p className="note" style={{ margin: 0 }}>① &quot;KMA에서 찾기&quot;를 누르면 KMA 검색 창이 열리고 영문이 복사됩니다. 검색 칸에 붙여 넣어 찾으세요. ② KMA 표준 한글을 적으면 일치·불일치가 자동으로 정해집니다. 없으면 &quot;KMA 없음&quot;, 판단이 어려우면 &quot;보류&quot;.</p>
        <div className="tbl" style={{ maxHeight: '60vh' }}>
          <table>
            <thead><tr><th>한글</th><th>영문</th><th>KMA 표준 한글</th><th>결과</th></tr></thead>
            <tbody>
              {list.slice(0, 300).map(t => {
                const k = last[t.id], typed = kos[t.id], tv = (typed ?? '').trim();
                return (
                  <tr key={t.id} className={css.krow}>
                    <td><b>{t.ko}</b>{t.prev_ko && <><br /><span className="note">옛: {t.prev_ko}</span></>}</td>
                    <td>{t.en || ''}<br />{t.en && <button className="btn ghost" type="button" style={{ marginTop: 4 }} onClick={() => find(t.en!.replace(/\s*\(.*?\)\s*/g, ' ').trim())}>KMA에서 찾기</button>}</td>
                    <td>
                      <input aria-label={`${t.ko}의 KMA 표준 한글`} placeholder={t.ko} value={koOf(t.id)}
                        style={typed !== undefined && tv ? { borderColor: tv === t.ko ? 'var(--ok)' : 'var(--bad)' } : undefined}
                        onChange={e => setKos(x => ({ ...x, [t.id]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') { const v = koOf(t.id).trim(); if (v) record(t.id, v === t.ko ? '일치' : '불일치'); } }} />
                      <br />
                      <input aria-label="메모" placeholder="메모(선택)" style={{ marginTop: 4 }} value={notes[t.id] || ''} onChange={e => setNotes(x => ({ ...x, [t.id]: e.target.value }))} />
                    </td>
                    <td className="row">{RESULTS.map(r => <button key={r} type="button" className={'btn ' + (k?.result === r ? '' : 'ghost')} onClick={() => record(t.id, r)}>{r}</button>)}</td>
                  </tr>
                );
              })}
              {list.length > 300 && <tr><td colSpan={4} className="note">앞의 300개만 보입니다. 출처로 좁히세요.</td></tr>}
            </tbody>
          </table>
        </div>
        {m && <div className={'msg' + (m.bad ? ' bad' : '')}>{m.t}</div>}
      </section>

      {isAdmin && (
        <section className="card" aria-labelledby="i-h">
          <h2 id="i-h">허락 자료 가져오기 (관리자)</h2>
          <p className="note" style={{ margin: 0 }}>KMA 또는 보건의료용어표준 자료를 <b>사용 허락을 받은 경우에만</b> 가져옵니다. CSV 형식: 영문,한글[,판]. 가져온 뒤 &quot;자동 대조&quot;를 누르면 수동 확인하지 않은 용어를 대조합니다.</p>
          <div className="form" style={{ gridTemplateColumns: '7em 1fr' }}>
            <label htmlFor="lic">허락 근거</label><input id="lic" value={lic} onChange={e => setLic(e.target.value)} placeholder="예: KMA 의학용어 사용 허락 공문 2026-○○호" />
            <label htmlFor="csv">CSV 파일</label><input id="csv" type="file" accept=".csv,text/csv" onChange={e => setFile(e.target.files?.[0] || null)} />
          </div>
          <div className="row">
            <button className="btn" type="button" disabled={!file} onClick={doImport}>가져오기</button>
            <button className="btn ghost" type="button" onClick={autoMatch}>자동 대조</button>
            <span className="muted">{imsg}</span>
          </div>
        </section>
      )}
    </main>
  );
}
