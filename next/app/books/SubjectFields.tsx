'use client';
// 학문 분야 관리(관리자): 이름·의학 용어 표시·순서·숨김·추가. 삭제는 없음(숨김으로).
import { useState } from 'react';
import { sb } from '@/lib/supabase';

export type Field = { id: string; name: string; medical_terms: boolean; sort: number; active: boolean };

export function SubjectFields({ fields, onChanged }: { fields: Field[]; onChanged: () => void }) {
  const [msg, setMsg] = useState('');
  const [nid, setNid] = useState(''); const [nname, setNname] = useState('');

  async function patch(id: string, p: Partial<Field>) {
    const { error } = await sb.from('subject_fields').update(p).eq('id', id);
    setMsg(error ? '저장하지 못했습니다: ' + error.message : '');
    onChanged();
  }
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const id = nid.trim(), name = nname.trim();
    if (!/^[a-z_]+$/.test(id)) { setMsg('분야 id는 영문 소문자와 밑줄(_)만 쓸 수 있습니다.'); return; }
    if (!name) { setMsg('분야 이름을 적으세요.'); return; }
    if (fields.some(f => f.id === id)) { setMsg('이미 있는 id입니다.'); return; }
    const sort = Math.max(0, ...fields.map(f => f.sort)) + 10;
    const { error } = await sb.from('subject_fields').insert({ id, name, medical_terms: false, sort, active: true });
    if (error) { setMsg('추가하지 못했습니다: ' + error.message); return; }
    setNid(''); setNname(''); setMsg(''); onChanged();
  }

  return (
    <section className="card" aria-labelledby="sf-h">
      <h2 id="sf-h">학문 분야 관리</h2>
      <p className="note" style={{ margin: 0 }}>삭제는 없고, 쓰지 않는 분야는 숨깁니다. 이름·순서를 바꾸고 칸을 벗어나면 저장됩니다.</p>
      {msg && <p className="msg bad" role="alert">{msg}</p>}
      <table>
        <thead><tr><th>id</th><th>이름</th><th>순서</th><th>의학 용어 대상</th><th>상태</th></tr></thead>
        <tbody>
          {fields.map(f => (
            <tr key={f.id}>
              <td><code>{f.id}</code></td>
              <td><input aria-label={`${f.id} 이름`} defaultValue={f.name} onBlur={e => { const v = e.target.value.trim(); if (v && v !== f.name) patch(f.id, { name: v }); }} /></td>
              <td><input aria-label={`${f.id} 순서`} type="number" style={{ width: 80 }} defaultValue={f.sort} onBlur={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== f.sort) patch(f.id, { sort: v }); }} /></td>
              <td><input aria-label={`${f.id} 의학 용어 대상`} type="checkbox" checked={f.medical_terms} onChange={e => patch(f.id, { medical_terms: e.target.checked })} /></td>
              <td><button type="button" className="btn ghost" onClick={() => patch(f.id, { active: !f.active })}>{f.active ? '숨기기' : '보이기'}</button> {!f.active && <span className="pill warn">숨김</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="row" onSubmit={add}>
        <label className="note" htmlFor="sf-id">새 분야 id</label><input id="sf-id" value={nid} onChange={e => setNid(e.target.value)} placeholder="예: radiology" />
        <label className="note" htmlFor="sf-name">이름</label><input id="sf-name" value={nname} onChange={e => setNname(e.target.value)} placeholder="예: 방사선학" />
        <button className="btn" type="submit">분야 추가</button>
      </form>
    </section>
  );
}
