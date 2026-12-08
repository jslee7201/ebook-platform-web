'use client';
// 그림 대장: 그림마다 출처·허락받은 산출물·인물 사진 동의를 기록하고, 산출물별로 막는 그림을 보여 줌(실시간). 기존 figures.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { pageHref } from '@/lib/stages';

type Book = { id: string; title: string; work_type: string };
type Fig = {
  id: number; book_id: string; no: string; caption: string | null; source_type: string; source_detail: string | null; credit_line: string | null;
  rights_status: string; permission_scope: string[]; contains_person: boolean; person_consent: boolean | null; action_plan: string | null; note: string | null;
};
type Form = { type: string; detail: string; credit: string; status: string; scope: string[]; person: string; pc: string; plan: string; note: string };

const P: Record<string, string> = { print: '종이책', ebook: '전자책', web: '웹뷰어', chatbot: '챗봇', ai_translation: 'AI 번역', audio: '오디오북', video: '영상' };
const cleared = (f: Fig, p: string) => (f.rights_status === '불필요' || (f.rights_status === '허락' && f.permission_scope.includes(p))) && (!f.contains_person || f.person_consent === true);
const needsWork = (f: Fig) => Object.keys(P).some(p => !cleared(f, p));
const byNo = (a: Fig, b: Fig) => a.no.localeCompare(b.no, 'ko', { numeric: true });
const EMPTY: Form = { type: '자체 제작', detail: '', credit: '', status: '불필요', scope: [], person: 'false', pc: '', plan: '', note: '' };

export function Figures() {
  const [books, setBooks] = useState<Book[]>([]);
  const [cur, setCur] = useState<string | undefined>(undefined);
  const curRef = useRef<string | undefined>(undefined);
  const [figs, setFigs] = useState<Fig[]>([]);
  const [loadErr, setLoadErr] = useState('');
  const [flash, setFlash] = useState<number | null>(null);
  const [view, setView] = useState('');
  const [live, setLive] = useState(false);

  const loadBooks = useCallback(async () => {
    const { data } = await sb.from('books').select('id,title,work_type').order('title');
    const list = (data as Book[]) || [];
    setBooks(list); setCur(prev => prev ?? list[0]?.id);
  }, []);

  const loadFigs = useCallback(async (id: string) => {
    const { data, error } = await sb.from('figures').select('*').eq('book_id', id);
    if (error) { setLoadErr(error.message); return; }
    setLoadErr(''); setFlash(null); setFigs((data as Fig[]).sort(byNo));
  }, []);

  // 두 함수 모두 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadBooks(); }, [loadBooks]);
  useEffect(() => { curRef.current = cur; }, [cur]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (cur) loadFigs(cur); }, [cur, loadFigs]);

  // 실시간: 지금 보는 책의 그림이 바뀌면 바로 반영
  useEffect(() => {
    const ch = sb.channel('figures').on('postgres_changes', { event: '*', schema: 'public', table: 'figures' }, p => {
      const n = p.new as Fig;
      if (n?.book_id !== curRef.current) return;
      setFigs(prev => { const i = prev.findIndex(f => f.id === n.id); return i >= 0 ? prev.map((f, k) => (k === i ? n : f)) : [...prev, n]; });
      setFlash(n.id);
    }).subscribe(s => { if (s === 'SUBSCRIBED') setLive(true); });
    return () => { sb.removeChannel(ch); };
  }, []);

  function pick(id: string) { setCur(id); loadBooks(); }

  // ---------- 수정 대화상자 ----------
  const dlg = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<Fig | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [dmsg, setDmsg] = useState('');
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(x => ({ ...x, [k]: e.target.value }));
  const toggle = (p: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(x => ({ ...x, scope: e.target.checked ? [...x.scope, p] : x.scope.filter(s => s !== p) }));

  function openEdit(f: Fig) {
    setEditing(f); setDmsg('');
    setForm({
      type: f.source_type, detail: f.source_detail || '', credit: f.credit_line || '', status: f.rights_status, scope: [...f.permission_scope],
      person: String(f.contains_person), pc: f.person_consent === null ? '' : String(f.person_consent), plan: f.action_plan || '', note: f.note || '',
    });
    dlg.current?.showModal();
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    const sub = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (sub?.value !== 'save' || !editing) return; e.preventDefault();
    const row = {
      source_type: form.type, source_detail: form.detail.trim() || null, credit_line: form.credit.trim() || null,
      rights_status: form.status, permission_scope: Object.keys(P).filter(p => form.scope.includes(p)),
      contains_person: form.person === 'true', person_consent: form.pc === '' ? null : form.pc === 'true',
      action_plan: form.plan || null, note: form.note.trim() || null,
    };
    const { error } = await sb.from('figures').update(row).eq('id', editing.id);
    if (error) { setDmsg('저장하지 못했습니다: ' + error.message); return; }
    dlg.current?.close(); if (cur) loadFigs(cur);
  }

  const list = view === 'todo' ? figs.filter(needsWork) : figs;

  return (
    <main>
      <div>
        <h1>그림 대장</h1>
        <p className="muted" style={{ margin: 0 }}>그림마다 출처, 허락받은 산출물, 인물 사진 동의를 기록합니다. 권리가 확인되지 않은 그림이 하나라도 있으면 그 산출물은 <a href={pageHref('rights')}>권리 게이트</a>에서 배포할 수 없고, 배포 중이던 산출물은 자동으로 멈춥니다. <span className={'pill' + (live ? ' ok' : '')}>{live ? '실시간 연결됨' : '연결 중…'}</span></p>
      </div>
      <div className="row" role="tablist" aria-label="책 선택">
        {books.map(b => <button key={b.id} type="button" role="tab" className={'btn ' + (b.id === cur ? '' : 'ghost')} aria-selected={b.id === cur} onClick={() => pick(b.id)}>{b.title} <span className="pill">{b.work_type}</span></button>)}
      </div>

      <section className="card" aria-labelledby="g-h">
        <h2 id="g-h">산출물별 그림 상태</h2>
        <div className="row">
          {Object.entries(P).map(([p, l]) => {
            const bl = figs.filter(f => !cleared(f, p)).map(f => f.no);
            return <span key={p} className={'pill ' + (bl.length ? 'bad' : 'ok')} title={bl.join(', ')}>{l}: {bl.length ? '막는 그림 ' + bl.length + '개 (' + bl.slice(0, 6).join(', ') + (bl.length > 6 ? '…' : '') + ')' : '모두 확인'}</span>;
          })}
        </div>
      </section>

      <section className="card" aria-labelledby="l-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="l-h">그림 목록 <span className="pill">{list.length} / {figs.length}</span></h2>
          <div className="row"><label className="note" htmlFor="f">보기</label><select id="f" value={view} onChange={e => setView(e.target.value)}><option value="">전체</option><option value="todo">처리 필요만</option></select></div>
        </div>
        <div className="tbl"><table>
          <thead><tr><th>그림</th><th>출처</th><th>권리</th><th>허락된 산출물</th><th>인물</th><th>처리 방침·메모</th><th></th></tr></thead>
          <tbody>
            {loadErr ? <tr><td colSpan={7}>{loadErr}</td></tr> : list.map(f => (
              <tr key={f.id} className={f.id === flash ? 'flash' : undefined}>
                <td><b>그림 {f.no}</b><br /><span className="note">{(f.caption || '').slice(0, 60)}</span></td>
                <td><span className={'pill ' + (f.source_type === '제3자' ? 'warn' : f.source_type === '미확인' ? 'bad' : '')}>{f.source_type}</span><br /><span className="note">{(f.source_detail || '').slice(0, 70)}</span></td>
                <td><span className={'pill ' + (f.rights_status === '불필요' || f.rights_status === '허락' ? 'ok' : f.rights_status === '거절' ? 'bad' : 'warn')}>{f.rights_status}</span></td>
                <td>{f.rights_status === '불필요' ? <span className="note">전체</span>
                  : f.permission_scope.length ? f.permission_scope.map((p, i) => <span key={p}>{i > 0 && ' '}<span className="pill">{P[p] || p}</span></span>)
                  : <span className="note">없음</span>}</td>
                <td>{f.contains_person ? <span className={'pill ' + (f.person_consent ? 'ok' : 'bad')}>{f.person_consent ? '동의 받음' : '동의 확인 필요'}</span> : <span className="note">-</span>}</td>
                <td>{f.action_plan && <><span className="pill">{f.action_plan}</span> </>}<span className="note">{f.note || ''}</span></td>
                <td><button className="btn ghost" type="button" onClick={() => openEdit(f)}>수정</button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>

      <dialog ref={dlg}>
        <form method="dialog" onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
          <h2>{editing ? `그림 ${editing.no}` : '그림'}</h2>
          <p className="note" style={{ margin: 0 }}>{editing?.caption || ''}</p>
          <div className="form">
            <label htmlFor="f_type">출처 유형</label><select id="f_type" value={form.type} onChange={set('type')}><option>자체 제작</option><option>원서 자체</option><option>제3자</option><option>저자 촬영</option><option>미확인</option></select>
            <label htmlFor="f_detail">원 출처</label><input id="f_detail" value={form.detail} onChange={set('detail')} />
            <label htmlFor="f_credit">출처 표기</label><input id="f_credit" value={form.credit} onChange={set('credit')} placeholder="책에 실을 출처 문구" />
            <label htmlFor="f_status">권리 상태</label><select id="f_status" value={form.status} onChange={set('status')}><option>불필요</option><option>확인 필요</option><option>요청 중</option><option>허락</option><option>거절</option></select>
            <span className="note">허락된 산출물</span>
            <div className="row">
              {Object.entries(P).map(([p, l]) => <label key={p} className="note"><input type="checkbox" value={p} checked={form.scope.includes(p)} onChange={toggle(p)} /> {l}</label>)}
            </div>
            <label htmlFor="f_person">인물 사진</label><select id="f_person" value={form.person} onChange={set('person')}><option value="false">없음</option><option value="true">있음</option></select>
            <label htmlFor="f_pc">인물 동의</label><select id="f_pc" value={form.pc} onChange={set('pc')}><option value="">확인 전</option><option value="true">동의 받음</option><option value="false">동의 없음</option></select>
            <label htmlFor="f_plan">처리 방침</label><select id="f_plan" value={form.plan} onChange={set('plan')}><option value="">-</option><option>유지</option><option>허락 요청</option><option>대체 그림 제작</option><option>삭제</option></select>
            <label htmlFor="f_note">메모</label><input id="f_note" value={form.note} onChange={set('note')} />
          </div>
          {dmsg && <div className="msg bad">{dmsg}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn ghost" value="cancel" formNoValidate>닫기</button><button className="btn" value="save">저장</button></div>
        </form>
      </dialog>
    </main>
  );
}
