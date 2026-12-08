'use client';
// 권리 게이트: 책마다 산출물별 계약 권리·추가 동의·배포 상태를 관리(실시간). 막는 그림은 figure_blockers로 확인. 기존 rights.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { pageHref } from '@/lib/stages';
import { useAuth } from '@/components/AuthProvider';

type Book = { id: string; title: string; work_type: string };
type Right = {
  id: number; book_id: string; product: string; contract: boolean; consent_status: string; consent_party: string | null;
  consent_at: string | null; consent_note: string | null; publish_status: string;
};
/* eslint-disable @typescript-eslint/no-explicit-any */
type Log = { changed_at: string; action: string; product: string; detail: any };

const P: Record<string, string> = { print: '종이책', ebook: '전자책(EPUB)', web: '웹뷰어', chatbot: '챗봇', ai_translation: 'AI 번역', audio: '오디오북', video: '영상' };
const ORDER = Object.keys(P);
const allowed = (r: Right) => r.contract || r.consent_status === '동의';

function logText(l: Log): string {
  if (l.action === 'figure_lock') return `${P[l.product]}: 그림 ${l.detail.figure} 권리 미확인으로 배포 중지`;
  if (l.action === 'consent') return `${P[l.product]} 동의 기록: ${l.detail.decision}${l.detail.note ? ' (' + l.detail.note + ')' : ''}`;
  const b = l.detail.before || {}, a = l.detail.after || {}; const ch: string[] = [];
  if (b.contract !== a.contract) ch.push(a.contract ? '계약 포함으로 변경' : '계약 해제');
  if (b.publish_status !== a.publish_status) ch.push(`배포 상태 ${b.publish_status}→${a.publish_status}`);
  if (b.consent_status !== a.consent_status) ch.push(`동의 ${b.consent_status}→${a.consent_status}`);
  return ch.length ? `${P[l.product]}: ${ch.join(', ')}` : '';
}

export function Rights() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [books, setBooks] = useState<Book[]>([]);
  const [cur, setCur] = useState<string | undefined>(undefined);
  const curRef = useRef<string | undefined>(undefined);
  const [rights, setRights] = useState<Right[]>([]);
  const [blockers, setBlockers] = useState<Record<string, string[]>>({});
  const [logs, setLogs] = useState<{ at: string; t: string }[] | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [live, setLive] = useState(false);
  const [m, setM] = useState<{ t: string; bad?: boolean } | null>(null);
  const mTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const msg = useCallback((t: string, bad?: boolean) => {
    setM({ t, bad }); clearTimeout(mTimer.current); mTimer.current = setTimeout(() => setM(null), 6000);
  }, []);
  useEffect(() => () => clearTimeout(mTimer.current), []);

  const loadBooks = useCallback(async () => {
    const { data } = await sb.from('books').select('id,title,work_type').order('title');
    const list = (data as Book[]) || [];
    setBooks(list); setCur(prev => prev ?? (list.find(b => b.title === '사람해부학')?.id || list[0]?.id));
  }, []);

  const loadLog = useCallback(async (id: string) => {
    const { data } = await sb.from('rights_log').select('*').eq('book_id', id).order('changed_at', { ascending: false }).limit(15);
    setLogs(((data as Log[]) || []).map(l => ({ at: l.changed_at, t: logText(l) })).filter(x => x.t));
  }, []);

  const loadRights = useCallback(async (id: string) => {
    const { data, error } = await sb.from('book_rights').select('*').eq('book_id', id);
    if (error) { msg('불러오지 못했습니다: ' + error.message, true); return; }
    const rs = (data as Right[]).sort((a, b) => ORDER.indexOf(a.product) - ORDER.indexOf(b.product));
    const res = await Promise.all(ORDER.map(p => sb.rpc('figure_blockers', { p_book: id, p_product: p })));
    setBlockers(Object.fromEntries(ORDER.map((p, i) => [p, ((res[i].data as any[]) || []).map(x => (typeof x === 'string' ? x : String(Object.values(x)[0])))])));
    setRights(rs); setFlash(null);
    loadLog(id);
  }, [msg, loadLog]);

  // 함수들은 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadBooks(); }, [loadBooks]);
  useEffect(() => { curRef.current = cur; }, [cur]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (cur) loadRights(cur); }, [cur, loadRights]);

  // 실시간: 지금 보는 책의 권리가 바뀌면 바로 반영(기존 행만 갱신)
  useEffect(() => {
    const ch = sb.channel('rights').on('postgres_changes', { event: '*', schema: 'public', table: 'book_rights' }, p => {
      const n = p.new as Right;
      if (n?.book_id !== curRef.current) return;
      setRights(prev => prev.map(r => (r.id === n.id ? n : r)));
      setFlash(n.id); loadLog(n.book_id);
    }).subscribe(s => { if (s === 'SUBSCRIBED') setLive(true); });
    return () => { sb.removeChannel(ch); };
  }, [loadLog]);

  function pick(id: string) { setCur(id); loadBooks(); }

  async function changePub(r: Right, v: string) {
    setRights(prev => prev.map(x => (x.id === r.id ? { ...x, publish_status: v } : x)));
    const { error } = await sb.from('book_rights').update({ publish_status: v }).eq('id', r.id);
    if (error) { msg(error.message, true); if (cur) loadRights(cur); } else msg('배포 상태를 바꿨습니다.');
  }
  async function changeContract(r: Right, checked: boolean) {
    setRights(prev => prev.map(x => (x.id === r.id ? { ...x, contract: checked } : x)));
    const { error } = await sb.from('book_rights').update({ contract: checked }).eq('id', r.id);
    if (error) { msg(error.message, true); if (cur) loadRights(cur); } else msg(checked ? '계약 포함으로 바꿨습니다.' : '계약에서 뺐습니다. 동의가 없으면 잠깁니다.');
  }

  // ---------- 동의 기록 대화상자 ----------
  const dlg = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<Right | null>(null);
  const [dec, setDec] = useState('동의');
  const [note, setNote] = useState('');
  const [cmsg, setCmsg] = useState('');

  function openConsent(r: Right) { setTarget(r); setNote(''); setCmsg(''); dlg.current?.showModal(); }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    const sub = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (sub?.value !== 'save' || !target) return; e.preventDefault();
    const { error } = await sb.rpc('record_consent', { p_book: target.book_id, p_product: target.product, p_decision: dec, p_note: note.trim() || null });
    if (error) { setCmsg(error.message); return; }
    dlg.current?.close(); msg('동의를 기록했습니다.'); if (cur) loadRights(cur);
  }

  const ok = rights.filter(r => allowed(r) && !(blockers[r.product] || []).length).length;
  const pub = rights.filter(r => r.publish_status === '배포').length;
  const need = rights.filter(r => !r.contract && r.consent_status === '필요');

  return (
    <main>
      <div>
        <h1>권리 게이트</h1>
        <p className="muted" style={{ margin: 0 }}>책마다 산출물별 계약 권리와 추가 동의를 관리합니다. 계약에 없고 동의도 없는 산출물은 <b>배포할 수 없습니다</b>. 이 규칙은 데이터베이스가 직접 지키므로 화면을 거치지 않아도 막힙니다. <span className={'pill' + (live ? ' ok' : '')}>{live ? '실시간 연결됨' : '연결 중…'}</span></p>
      </div>

      <div className="row" role="tablist" aria-label="책 선택">
        {books.map(b => <button key={b.id} type="button" role="tab" className={'btn ' + (b.id === cur ? '' : 'ghost')} aria-selected={b.id === cur} onClick={() => pick(b.id)}>{b.title} <span className="pill">{b.work_type}</span></button>)}
      </div>

      <section className="card" aria-labelledby="sum-h">
        <h2 id="sum-h">요약</h2>
        <div className="row">
          <span className="pill ok">배포 가능 {ok} / {rights.length}</span><span className="pill">배포 중 {pub}</span>
          {need.length > 0 && <span className="pill warn">동의 필요: {need.map(r => P[r.product] + '(' + (r.consent_party || '') + ')').join(', ')}</span>}
        </div>
      </section>

      <section className="card" aria-labelledby="t-h">
        <h2 id="t-h">산출물별 권리</h2>
        <div className="tbl"><table>
          <thead><tr><th>산출물</th><th>계약</th><th>추가 동의</th><th>게이트</th><th>배포 상태</th><th hidden={!isAdmin}>관리</th></tr></thead>
          <tbody>
            {rights.map(r => {
              const a = allowed(r), bl = blockers[r.product] || [];
              return (
                <tr key={r.id} className={r.id === flash ? 'flash' : undefined}>
                  <td><b>{P[r.product]}</b></td>
                  <td>{r.contract ? <span className="pill ok">계약 포함</span> : <span className="pill">계약 없음</span>}</td>
                  <td>{r.contract ? <span className="note">필요 없음</span> : <>
                    <span className={'pill ' + (r.consent_status === '동의' ? 'ok' : r.consent_status === '거절' ? 'bad' : 'warn')}>{r.consent_party || ''} {r.consent_status}</span>
                    {r.consent_at && <><br /><span className="note">{new Date(r.consent_at).toLocaleDateString('ko-KR')}{r.consent_note ? ' · ' + r.consent_note : ''}</span></>}
                    <br /><button className="btn ghost" type="button" onClick={() => openConsent(r)} style={{ marginTop: 4 }}>동의 기록</button>
                  </>}</td>
                  <td>{!a ? <span className="pill bad">잠금</span>
                    : bl.length ? <><span className="pill warn">그림 {bl.length}개 미확인</span><br /><a className="note" href={pageHref('figures')}>{bl.slice(0, 5).join(', ')}</a></>
                    : <span className="pill ok">배포 가능</span>}</td>
                  <td>{isAdmin
                    ? <select aria-label={`${P[r.product]} 배포 상태`} value={r.publish_status} onChange={e => changePub(r, e.target.value)}>
                      {['잠금', '준비', '배포'].map(s => <option key={s} disabled={!a && s !== '잠금'}>{s}</option>)}
                    </select>
                    : r.publish_status}</td>
                  <td hidden={!isAdmin}><label className="note"><input type="checkbox" checked={r.contract} onChange={e => changeContract(r, e.target.checked)} /> 계약 포함</label></td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        {m && <div className={'msg' + (m.bad ? ' bad' : '')}>{m.t}</div>}
        <p className="note" style={{ margin: 0 }}>동의 철회나 계약 해제가 기록되면 그 산출물은 자동으로 잠깁니다. 저자·역자는 자기 책의 동의만 기록할 수 있고, 관리자는 대리로 기록할 수 있습니다(누가 언제 기록했는지 남습니다).</p>
      </section>

      <section className="card" aria-labelledby="log-h">
        <h2 id="log-h">변경 기록</h2>
        <ul style={{ margin: 0, paddingLeft: '1.2em', display: 'grid', gap: 4 }} className="note">
          {logs && (logs.length ? logs.map((l, i) => <li key={i}>{new Date(l.at).toLocaleString('ko-KR')} · {l.t}</li>) : <li>기록이 없습니다.</li>)}
        </ul>
      </section>

      <dialog ref={dlg}>
        <form method="dialog" onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
          <h2>{target ? `${P[target.product]} 추가 동의` : '동의 기록'}</h2>
          <p className="note" style={{ margin: 0 }}>{target && `동의할 상대: ${target.consent_party || '-'} · 지금 상태: ${target.consent_status}${isAdmin ? ' · 관리자는 받은 동의를 대리로 기록합니다.' : ''}`}</p>
          <div className="form">
            <label htmlFor="c_dec">결정</label><select id="c_dec" value={dec} onChange={e => setDec(e.target.value)}><option>동의</option><option>거절</option><option value="필요">미정으로 되돌리기</option></select>
            <label htmlFor="c_note">근거·메모</label><input id="c_note" value={note} onChange={e => setNote(e.target.value)} placeholder="예: 저자 이메일 동의(11-26), 포털 동의서" />
          </div>
          {cmsg && <div className="msg bad">{cmsg}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn ghost" value="cancel" formNoValidate>닫기</button><button className="btn" value="save">기록</button></div>
        </form>
      </dialog>
    </main>
  );
}
