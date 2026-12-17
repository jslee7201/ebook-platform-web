'use client';
// 그림 원본 검수 › PDF에서 그림 꺼내기: 1단계 '꺼내 보기'(DB에 안 씀) → 2단계 '그림 대장에 등록하고 올리기'.
import { useEffect, useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { getPdfjs } from '@/lib/cdn';
import { fileNameFor, mergeSourceFiles, normNo, pairImages, staleFiles, type CaptionBlock } from '@/lib/pdffigures';
import { extractImages, type Extracted } from './pdfExtract';
import css from './figreview.module.css';

type Ms = { id: string; filename: string; mime: string | null; convert_status: string | null; storage_path: string };
type ExFig = { id: number | string; no: string; source_files: string[] | null };
type Cap = { key: string; no: string; caption: string; page: number };
type Preview = { imgs: Extracted[]; caps: Cap[]; failed: number };

const OUT = ''; // '빼기'
const safeName = (n: string) => n.replace(/[^\w.-]/g, '_');
const mb = (b: number) => (b / 1048576).toFixed(1);

export function PdfFigures({ book, uid, onDone }: { book: string; uid: string | null; onDone: () => Promise<void> | void }) {
  const [msList, setMsList] = useState<Ms[]>([]);
  const [msId, setMsId] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad: boolean } | null>(null);
  const [pv, setPv] = useState<Preview | null>(null);
  const [assign, setAssign] = useState<string[]>([]); // 이미지 순번 → 그림(설명) key 또는 '빼기'
  const [on, setOn] = useState<Record<string, boolean>>({}); // 설명 key → 등록
  const [text, setText] = useState<Record<string, string>>({}); // 설명 key → 고친 설명 글
  const [existing, setExisting] = useState<Map<string, ExFig>>(new Map());

  // 이 책의 PDF 원고(변환 전이 아닌 것)
  useEffect(() => {
    let alive = true;
    sb.from('manuscripts').select('id,filename,mime,convert_status,storage_path').eq('book_id', book).order('created_at', { ascending: false }).then(({ data }) => {
      if (!alive) return;
      const list = ((data as Ms[]) || []).filter(m => ((m.mime || '').includes('pdf') || /\.pdf$/i.test(m.filename)) && m.convert_status !== '변환 전');
      setMsList(list); setMsId(list[0]?.id || '');
    });
    return () => { alive = false; };
  }, [book]);

  async function loadExisting(): Promise<Map<string, ExFig>> {
    const { data, error } = await sb.from('figures').select('id,no,source_files').eq('book_id', book);
    if (error) throw new Error('그림 대장을 읽지 못했습니다: ' + error.message);
    return new Map(((data as ExFig[]) || []).map(f => [normNo(f.no), f]));
  }

  // ---------- 1단계: 꺼내 보기(DB에 안 씀) ----------
  async function preview() {
    const m = msList.find(x => x.id === msId); if (!m) return;
    setBusy(true); setPv(null); setMsg({ t: '원고 PDF 받는 중…', bad: false });
    try {
      const { data: f, error } = await sb.storage.from('manuscripts').download(m.storage_path);
      if (error || !f) throw new Error('원고를 받지 못했습니다: ' + (error?.message || ''));
      const lib = await getPdfjs();
      const pdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
      let failed = 0;
      const imgs = await extractImages(pdf, (p, t) => setMsg({ t: `이미지 꺼내는 중 ${p}/${t}쪽`, bad: false }), () => { failed++; });
      const pages = pdf.numPages; pdf.destroy();
      setMsg({ t: '설명 줄 읽는 중…', bad: false });
      const { data: bl, error: be } = await sb.from('structured_blocks').select('seq,page,type,text,bbox').eq('manuscript_id', m.id).order('seq');
      if (be) throw new Error('블록을 읽지 못했습니다: ' + be.message);
      const perPage = new Map<number, number>();
      const blocks: CaptionBlock[] = ((bl as Omit<CaptionBlock, 'order'>[]) || []).map(b => {
        const order = perPage.get(b.page) ?? 0; perPage.set(b.page, order + 1);
        return { ...b, bbox: b.bbox ?? null, order };
      });
      const pr = pairImages(imgs, blocks);
      const ex = await loadExisting();
      // 그림(설명) 목록: 이미지가 붙은 것 + 이미지 없는 것, 쪽 순서
      const caps: Cap[] = [
        ...pr.figures.map((x, i) => ({ key: 'f' + i, no: x.no, caption: x.caption, page: x.page })),
        ...pr.noImage.map((x, i) => ({ key: 'n' + i, no: x.no, caption: x.caption, page: x.page })),
      ].sort((a, b) => a.page - b.page);
      // 이미지 순서: 짝지은 순서(위→아래, 왼→오른) 다음 설명 없는 이미지
      const order: Extracted[] = [], asg: string[] = [];
      pr.figures.forEach((x, i) => x.images.forEach(im => { order.push(im as Extracted); asg.push('f' + i); }));
      pr.orphans.forEach(im => { order.push(im as Extracted); asg.push(OUT); });
      setExisting(ex); setAssign(asg);
      setOn(Object.fromEntries(caps.map(c => [c.key, true])));
      setText(Object.fromEntries(caps.map(c => [c.key, c.caption])));
      setPv({ imgs: order, caps, failed });
      setMsg({ t: `꺼냈습니다: ${pages}쪽에서 이미지 ${order.length}개, 그림 ${pr.figures.length}개.` + (failed ? ` 풀지 못한 이미지 ${failed}개.` : ''), bad: failed > 0 });
    } catch (e) {
      setMsg({ t: (e as Error).message, bad: true });
    } finally { setBusy(false); }
  }

  // 지금 짝 기준 그림별 이미지
  const rows = useMemo(() => (pv?.caps || []).map(c => ({ ...c, idx: assign.flatMap((k, i) => (k === c.key ? [i] : [])) })), [pv, assign]);
  const withImg = rows.filter(r => r.idx.length);
  const noImg = rows.filter(r => !r.idx.length);
  const loose = assign.flatMap((k, i) => (k === OUT ? [i] : []));
  const bytes = withImg.filter(r => on[r.key]).reduce((s, r) => s + r.idx.reduce((t, i) => t + pv!.imgs[i].blob.size, 0), 0);
  const picks = (pv?.caps || []).map(c => ({ key: c.key, label: `그림 ${c.no} (p.${c.page})` }));
  const setA = (i: number, k: string) => setAssign(a => a.map((x, j) => (j === i ? k : x)));

  function thumb(i: number) {
    const im = pv!.imgs[i];
    return (
      <figure key={i} className={css.pfThumb}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={im.thumb} alt={`p.${im.page} 이미지 ${im.w}×${im.h}`} />
        <figcaption className="note">p.{im.page} · {im.w}×{im.h}{im.w !== im.pxW ? ` (원래 ${im.pxW}×${im.pxH})` : ''}</figcaption>
        <select aria-label="소속 그림" value={assign[i]} onChange={e => setA(i, e.target.value)}>
          <option value={OUT}>빼기</option>
          {picks.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </figure>
    );
  }

  // ---------- 2단계: 그림 대장에 등록하고 올리기(DB·저장소에 씀) ----------
  async function register() {
    if (!pv) return;
    // 같은 번호가 둘 이상이면 한 그림으로 합침(첫 설명 글·쪽)
    const groups = new Map<string, { no: string; caption: string; page: number; idx: number[] }>();
    for (const r of withImg.filter(r => on[r.key])) {
      const k = normNo(r.no), g = groups.get(k);
      if (g) g.idx.push(...r.idx);
      else groups.set(k, { no: r.no, caption: (text[r.key] ?? r.caption).trim(), page: r.page, idx: [...r.idx] });
    }
    const list = [...groups.values()];
    if (!list.length) { setMsg({ t: '등록할 그림이 없습니다.', bad: true }); return; }
    if (!confirm(`그림 ${list.length}개를 그림 대장에 등록하고 원본 이미지를 올립니다. 진행할까요?`)) return;
    setBusy(true);
    let added = 0, updated = 0, files = 0, removed = 0; const fails: string[] = [];
    try {
      const ex = await loadExisting();
      for (const [n, g] of list.entries()) {
        setMsg({ t: `등록하고 올리는 중 ${n + 1}/${list.length}: 그림 ${g.no}`, bad: false });
        const names = g.idx.map((_, k) => fileNameFor(g.no, k + 1));
        const old = ex.get(normNo(g.no));
        const row: Record<string, unknown> = old
          ? { book_id: book, no: old.no, caption: g.caption, source_files: mergeSourceFiles(old.source_files, names) }
          : { book_id: book, no: g.no, caption: g.caption, source_files: names, source_type: '미확인', rights_status: '확인 필요', note: `PDF 원고 p.${g.page}에서 꺼냄` };
        const { data: fr, error: fe } = await sb.from('figures').upsert(row, { onConflict: 'book_id,no' }).select('id').single();
        if (fe || !fr) { fails.push(`그림 ${g.no}(${fe?.message || '저장 안 됨'})`); continue; }
        const fid = (fr as { id: number | string }).id;
        if (old) updated++; else added++;
        for (const [k, i] of g.idx.entries()) {
          const im = pv.imgs[i], name = names[k], path = `${book}/${fid}/orig/${safeName(name)}`;
          const u = await sb.storage.from('figure-images').upload(path, im.blob, { upsert: true, contentType: 'image/jpeg' });
          if (u.error) { fails.push(`${name}(${u.error.message})`); continue; }
          const r2 = await sb.from('figure_images').upsert({ figure_id: fid, filename: name, variant: '원본', storage_path: path, natural_w: im.w, natural_h: im.h, bytes: im.blob.size, uploaded_by: uid, uploaded_at: new Date().toISOString() }, { onConflict: 'figure_id,filename,variant' });
          if (r2.error) { fails.push(`${name}(${r2.error.message})`); continue; }
          files++;
        }
        // 다시 꺼냈을 때 새 목록에 없는 옛 PDF- 원본(사람이 올린 파일·수정본은 그대로)
        if (old) {
          const { data: oi } = await sb.from('figure_images').select('id,filename,storage_path').eq('figure_id', fid).eq('variant', '원본');
          const rowsOld = (oi as { id: number | string; filename: string; storage_path: string }[]) || [];
          const stale = new Set(staleFiles([...new Set([...(old.source_files || []), ...rowsOld.map(x => x.filename)])], names));
          const gone = rowsOld.filter(x => stale.has(x.filename));
          if (gone.length) {
            const d = await sb.from('figure_images').delete().in('id', gone.map(x => x.id));
            if (d.error) fails.push(`그림 ${g.no} 옛 파일 행(${d.error.message})`);
            else {
              const s = await sb.storage.from('figure-images').remove(gone.map(x => x.storage_path));
              if (s.error) fails.push(`그림 ${g.no} 옛 파일(${s.error.message})`);
              removed += gone.length;
            }
          }
        }
      }
      setMsg({ t: `끝: 등록 ${added} · 갱신 ${updated} · 올린 파일 ${files} · 지운 옛 파일 ${removed}` + (fails.length ? ` · 실패 ${fails.length}: ${fails.join(', ')}` : ''), bad: fails.length > 0 });
      setExisting(await loadExisting());
      await onDone();
    } catch (e) {
      setMsg({ t: (e as Error).message, bad: true });
    } finally { setBusy(false); }
  }

  if (!msList.length) return null;
  return (
    <section className="card" aria-labelledby="pf-h">
      <h2 id="pf-h">PDF에서 그림 꺼내기</h2>
      <p className="note" style={{ margin: 0 }}>PDF 원고 속 이미지를 꺼내 [그림 N-M] 설명 줄과 짝지어 봅니다. &apos;꺼내 보기&apos;는 아무것도 저장하지 않습니다. 확인한 뒤 &apos;그림 대장에 등록하고 올리기&apos;를 누르면 그림 대장과 원본 이미지에 씁니다.</p>
      <div className="row">
        <label className="note" htmlFor="pf-ms">원고</label>
        {msList.length > 1
          ? <select id="pf-ms" value={msId} disabled={busy} onChange={e => { setMsId(e.target.value); setPv(null); }}>{msList.map(m => <option key={m.id} value={m.id}>{m.filename}</option>)}</select>
          : <b id="pf-ms">{msList[0].filename}</b>}
        <button className="btn" type="button" disabled={busy || !msId} onClick={preview}>꺼내 보기</button>
      </div>
      {msg && <div className={'msg' + (msg.bad ? ' bad' : '')}>{msg.t}</div>}

      {pv && <>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="note">그림 {withImg.length}개 · 등록 {withImg.filter(r => on[r.key]).length}개 · 예상 용량 {mb(bytes)}MB{pv.failed ? ` · 풀지 못한 이미지 ${pv.failed}개` : ''}</span>
          <button className="btn" type="button" disabled={busy || !withImg.some(r => on[r.key])} onClick={register}>그림 대장에 등록하고 올리기</button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className={css.pfTable}>
            <thead><tr><th>등록</th><th>번호</th><th>설명 글</th><th>쪽</th><th>이미지</th><th></th></tr></thead>
            <tbody>
              {withImg.map(r => (
                <tr key={r.key}>
                  <td><input type="checkbox" aria-label={`그림 ${r.no} 등록`} checked={!!on[r.key]} onChange={e => setOn(o => ({ ...o, [r.key]: e.target.checked }))} /></td>
                  <td><b>{r.no}</b></td>
                  <td><input aria-label={`그림 ${r.no} 설명 글`} style={{ width: '100%', minWidth: 220 }} value={text[r.key] ?? ''} onChange={e => setText(t => ({ ...t, [r.key]: e.target.value }))} /></td>
                  <td>{r.page}</td>
                  <td><div className={css.pfThumbs}>{r.idx.map(thumb)}</div></td>
                  <td>{existing.has(normNo(r.no)) && <span className="pill warn">덮어씀</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 style={{ margin: '8px 0 0', fontSize: 15 }}>설명 없는 이미지 <span className="pill">{loose.length}</span></h3>
        {loose.length ? <div className={css.pfThumbs}>{loose.map(thumb)}</div> : <p className="note">없습니다.</p>}
        <h3 style={{ margin: '8px 0 0', fontSize: 15 }}>이미지 없는 설명 <span className="pill">{noImg.length}</span></h3>
        {noImg.length
          ? <ul className="note" style={{ margin: 0 }}>{noImg.map(r => <li key={r.key}>그림 {r.no} (p.{r.page}) {r.caption}</li>)}</ul>
          : <p className="note">없습니다.</p>}
      </>}
    </section>
  );
}
