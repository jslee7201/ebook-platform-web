'use client';
// 그림 원본 검수: 원본 이미지 올리기, 원본 해상도 확대 보기, 확대 확인 기록, 판독 항목 판정·추가. 기존 figreview.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { PdfFigures } from './PdfFigures';
import css from './figreview.module.css';

type Id = number | string;
type Book = { id: string; title: string };
type Fig = { id: Id; no: string; caption: string | null; source_files: string[] | null };
type Img = { id: Id; figure_id: Id; filename: string; variant: string; storage_path: string; natural_w: number; natural_h: number };
type Find = { id: Id; figure_id: Id; item: string; category: string; source: string; status: string; verdict_note: string | null; reviewed_at: string | null; ai_view_px: number | null };
type Region = { x: number; y: number; w: number; h: number };
type Check = { finding_id: Id; zoom: number; region: Region; checked_at: string };

const ST: Record<string, string> = { '확인 필요': 'warn', '오류 확정': 'bad', '문제 없음(오판)': 'ok', '수정 완료': 'ok', '저자 결정': '' };
const NEED_ZOOM = ['오류 확정', '문제 없음(오판)'];
const DECS = ['오류 확정', '문제 없음(오판)', '수정 완료', '저자 결정'];
const ZOOMS: [string, string][] = [['fit', '맞춤'], ['0.5', '50%'], ['1', '100%'], ['2', '200%'], ['3', '300%']];
const fmt = (t: string | null) => (t ? new Date(t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '');

export function FigReview() {
  const { session, profile } = useAuth();
  const uid = session?.user.id ?? null;
  const [books, setBooks] = useState<Book[]>([]);
  const [cur, setCur] = useState<string | undefined>(undefined);
  const [figs, setFigs] = useState<Fig[]>([]);
  const [imgs, setImgs] = useState<Img[]>([]);
  const [finds, setFinds] = useState<Find[]>([]);
  const [checks, setChecks] = useState<Check[]>([]);
  const [ver, setVer] = useState(0); // 다시 불러올 때마다 서명 URL도 새로 받음(기존 화면과 같음)
  const [figId, setFigId] = useState<Id | null>(null);
  const [imgId, setImgId] = useState<Id | null>(null);
  const [findId, setFindId] = useState<Id | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [umsg, setUmsg] = useState<{ t: string; bad: boolean } | null>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const curRef = useRef<string | undefined>(undefined);

  const loadBooks = useCallback(async () => {
    const { data } = await sb.from('books').select('id,title').order('title');
    const list = (data as Book[]) || [];
    setBooks(list);
    setCur(prev => prev ?? (list.find(b => b.title === '사람해부학') || list[0])?.id);
  }, []);

  const loadAll = useCallback(async (book: string) => {
    const { data: f } = await sb.from('figures').select('id,no,caption,source_files').eq('book_id', book);
    const fl = ((f as Fig[]) || []).sort((a, b) => a.no.localeCompare(b.no, 'ko', { numeric: true }));
    const ids = fl.map(x => x.id);
    const [a, b, c] = await Promise.all([
      sb.from('figure_images').select('*').in('figure_id', ids),
      sb.from('figure_findings').select('*').in('figure_id', ids).order('id'),
      sb.from('figure_zoom_checks').select('*').in('figure_id', ids).order('checked_at', { ascending: false })]);
    if (curRef.current !== book) return;
    const fd = (b.data as Find[]) || [];
    setFigs(fl); setImgs((a.data as Img[]) || []); setFinds(fd); setChecks((c.data as Check[]) || []); setVer(v => v + 1);
    setFigId(prev => (prev !== null && fl.some(x => x.id === prev) ? prev : (fl.find(x => fd.some(y => y.figure_id === x.id && y.status === '확인 필요')) || fl[0])?.id ?? null));
  }, []);

  // 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadBooks(); }, [loadBooks]);
  useEffect(() => {
    curRef.current = cur;
    if (cur) loadAll(cur);
  }, [cur, loadAll]);

  // ---------- 지금 고른 그림·원본·항목 ----------
  const fig = figs.find(x => x.id === figId) || null;
  const imgList = imgs.filter(i => i.figure_id === fig?.id && i.variant === '원본').sort((a, b) => a.filename.localeCompare(b.filename, 'en', { numeric: true }));
  const img = imgList.find(i => i.id === imgId) || imgList[0] || null;
  const find = finds.find(x => x.id === findId) || null;
  const imgW = img?.natural_w ?? 0;

  // 서명 URL(15분)
  const [url, setUrl] = useState<{ key: string; url?: string; err?: string } | null>(null);
  const imgKey = img ? `${img.id}|${img.storage_path}|${ver}` : '';
  const imgPath = img?.storage_path;
  useEffect(() => {
    if (!imgKey || !imgPath) return;
    let alive = true;
    sb.storage.from('figure-images').createSignedUrl(imgPath, 900).then(({ data, error }) => {
      if (alive) setUrl({ key: imgKey, url: data?.signedUrl, err: error?.message });
    });
    return () => { alive = false; };
  }, [imgKey, imgPath]);
  const sig = url && url.key === imgKey ? url : null;
  const [loaded, setLoaded] = useState(''); // 다 불러온 이미지의 URL
  const [sizeWarn, setSizeWarn] = useState('');
  const isLoaded = !!sig?.url && loaded === sig.url;

  const fitZoom = useCallback((w: number) => Math.min(1, ((viewRef.current?.clientWidth ?? 0) - 2) / w), []);
  // 창 크기가 바뀌면 맞춤 배율을 다시 계산
  useEffect(() => {
    if (!fitMode || !imgW) return;
    const f = () => setZoom(fitZoom(imgW));
    addEventListener('resize', f);
    return () => removeEventListener('resize', f);
  }, [fitMode, imgW, fitZoom]);

  function onImgLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    if (!img || !sig?.url) return;
    setSizeWarn(e.currentTarget.naturalWidth !== img.natural_w ? '경고: 불러온 이미지 크기가 기록된 원본 크기와 다릅니다.' : '');
    if (fitMode) setZoom(fitZoom(img.natural_w));
    setLoaded(sig.url);
  }
  function pickZoom(z: string) {
    const fit = z === 'fit'; setFitMode(fit);
    if (!fit) setZoom(+z);
    else if (img && isLoaded) setZoom(fitZoom(img.natural_w));
  }

  // 기록 버튼 안내: 기록 결과 메시지는 같은 항목·배율·원본일 때만 보여 줌
  const recKey = `${findId}|${zoom}|${img?.id}`;
  const [recDone, setRecDone] = useState<{ key: string; t: string } | null>(null);
  const recOk = !!img && zoom >= 1 && !!find;
  const recTitle = !find ? '판독 항목을 먼저 고르세요' : !img ? '원본이 없습니다' : zoom < 1 ? '100% 이상으로 확대하세요' : '';
  const recMsg = recDone && recDone.key === recKey ? recDone.t
    : !find ? '아래 판독 항목을 고른 뒤, 100% 이상으로 확대해 해당 부분을 보고 누르세요.'
    : zoom < 1 ? '지금은 축소 보기입니다. 100% 이상으로 확대해야 기록할 수 있습니다.' : '';

  function region(): Region {
    const v = viewRef.current!, w = img!.natural_w, h = img!.natural_h;
    return { x: Math.round(v.scrollLeft / zoom), y: Math.round(v.scrollTop / zoom), w: Math.round(Math.min(v.clientWidth / zoom, w)), h: Math.round(Math.min(v.clientHeight / zoom, h)) };
  }

  // ---------- 원본 확인 기록 ----------
  async function record() {
    if (!find || !img || !fig || zoom < 1) return;
    const row = { figure_id: fig.id, image_id: img.id, finding_id: find.id, region: region(), zoom: +zoom.toFixed(3), screen_px: viewRef.current?.clientWidth, checked_by: uid };
    const { error } = await sb.from('figure_zoom_checks').insert(row);
    setRecDone({ key: recKey, t: error ? '기록하지 못했습니다: ' + error.message : `기록했습니다: ${Math.round(zoom * 100)}% · 영역 x${row.region.x} y${row.region.y} ${row.region.w}×${row.region.h}px. 이제 판정할 수 있습니다.` });
    const { data } = await sb.from('figure_zoom_checks').select('*').in('figure_id', figs.map(x => x.id)).order('checked_at', { ascending: false });
    setChecks((data as Check[]) || []);
  }

  // ---------- 올리기 ----------
  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget, files = [...(input.files || [])]; let ok = 0; const miss: string[] = [];
    if (!cur) return;
    for (const [i, f] of files.entries()) {
      setUmsg({ t: `올리는 중 ${i + 1}/${files.length}: ${f.name}`, bad: false });
      const target = figs.find(x => (x.source_files || []).includes(f.name));
      if (!target) { miss.push(f.name); continue; }
      const bmp = await createImageBitmap(f); const w = bmp.width, h = bmp.height; bmp.close();
      const safe = `${cur}/${target.id}/orig/${f.name.replace(/[^\w.-]/g, '_')}`;
      const r = await sb.storage.from('figure-images').upload(safe, f, { upsert: true, contentType: f.type || 'image/png' });
      if (r.error) { miss.push(f.name + '(' + r.error.message + ')'); continue; }
      const r2 = await sb.from('figure_images').upsert({ figure_id: target.id, filename: f.name, variant: '원본', storage_path: safe, natural_w: w, natural_h: h, bytes: f.size, uploaded_by: uid, uploaded_at: new Date().toISOString() }, { onConflict: 'figure_id,filename,variant' });
      if (r2.error) { miss.push(f.name + '(' + r2.error.message + ')'); continue; }
      ok++;
    }
    setUmsg({ t: `원본 ${ok}개를 올렸습니다.` + (miss.length ? ` 연결하지 못한 파일: ${miss.join(', ')}` : ''), bad: miss.length > 0 });
    input.value = ''; await loadAll(cur);
  }

  // ---------- 판정 ----------
  const dd = useRef<HTMLDialogElement>(null);
  const [deciding, setDeciding] = useState<{ id: Id; status: string; item: string } | null>(null);
  const [dn, setDn] = useState('');
  const [dmsg, setDmsg] = useState('');
  function openDecide(f: Find, status: string) { setDeciding({ id: f.id, status, item: f.item }); setDn(''); setDmsg(''); dd.current?.showModal(); }
  async function decide(e: React.FormEvent) {
    e.preventDefault(); if (!deciding) return;
    const { error } = await sb.from('figure_findings').update({ status: deciding.status, verdict_note: dn.trim() }).eq('id', deciding.id);
    if (error) { setDmsg(error.message); return; }
    dd.current?.close(); if (cur) await loadAll(cur);
  }

  // ---------- 항목 추가 ----------
  const [ai, setAi] = useState(''); const [ac, setAc] = useState('레이블 오기'); const [as, setAs] = useState('사람'); const [apx, setApx] = useState('');
  async function addFind(e: React.FormEvent) {
    e.preventDefault(); if (!fig) return;
    const { error } = await sb.from('figure_findings').insert({ figure_id: fig.id, item: ai.trim(), category: ac, source: as, ai_view_px: apx ? +apx : null });
    if (error) { alert(error.message); return; } setAi(''); setApx(''); if (cur) await loadAll(cur);
  }

  // ---------- 고르기 ----------
  function pickBook(id: string) { setCur(id); setFigId(null); setImgId(null); setFindId(null); loadBooks(); }
  function pickFig(id: Id) { setFigId(id); setImgId(null); setFindId(null); setFitMode(true); }

  const cnt = (s: string) => finds.filter(f => f.status === s).length;
  const want = figs.reduce((n, f) => n + (f.source_files || []).length, 0), have = imgs.filter(i => i.variant === '원본').length;
  const figFinds = finds.filter(x => x.figure_id === fig?.id);
  const zOk = zoom >= 1;

  return (
    <main>
      <div>
        <h1>그림 원본 검수</h1>
        <p className="muted" style={{ margin: 0 }}>AI 그림 판독은 축소 이미지에서 비슷한 글자를 틀립니다(파일럿: &apos;과산화소체&apos;를 &apos;파산화소체&apos;로 오판). 그래서 그림 오류를 <b>확정하거나 기각하려면</b>, 해당 부분을 <b>원본 해상도(100% 이상)로 확대해 확인한 기록</b>이 있어야 합니다. 기록은 확대 배율과 본 영역(원본 화소 좌표)으로 남습니다.</p>
      </div>
      <div className="row" role="tablist" aria-label="책 선택">
        {books.map(b => <button key={b.id} role="tab" type="button" className={'btn' + (b.id === cur ? '' : ' ghost')} aria-selected={b.id === cur} onClick={() => pickBook(b.id)}>{b.title}</button>)}
      </div>

      <section className="card" aria-labelledby="u-h">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 id="u-h">원본 이미지</h2><span className="note">원본 {have} / {want}개 올라옴</span></div>
        <div className="row"><label className="note" htmlFor="up">원본 파일 올리기(여러 개 선택 가능 · 파일 이름으로 그림에 연결)</label><input type="file" id="up" accept="image/*" multiple onChange={upload} /></div>
        {umsg && <div className={'msg' + (umsg.bad ? ' bad' : '')}>{umsg.t}</div>}
      </section>

      {cur && <PdfFigures key={cur} book={cur} uid={uid} isAdmin={profile?.role === 'admin'} onDone={() => loadAll(cur)} />}

      <div className={css.lay}>
        <section className="card" aria-labelledby="l-h">
          <h2 id="l-h">그림</h2>
          <div className="row">{Object.keys(ST).map(s => <span key={s} className={'pill ' + ST[s]}>{s} {cnt(s)}</span>)}</div>
          <div className={css.figs}>
            {figs.map(f => {
              const fs = finds.filter(x => x.figure_id === f.id), open = fs.filter(x => x.status === '확인 필요').length, hasImg = imgs.some(i => i.figure_id === f.id);
              return (
                <button key={f.id} type="button" className={css.fig} aria-current={f.id === fig?.id} onClick={() => pickFig(f.id)}>
                  <b style={{ minWidth: '4.5em' }}>그림 {f.no}</b>
                  <span className="note" style={{ flex: 1 }}>{hasImg ? '' : '원본 없음 · '}항목 {fs.length}</span>
                  {open > 0 && <span className="pill warn">{open}</span>}
                </button>
              );
            })}
          </div>
        </section>

        <section className="card" aria-labelledby="v-h">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 id="v-h">보기</h2>
            <div className="row">
              {imgList.length > 1 && imgList.map(i => <button key={i.id} type="button" className={'btn' + (i.id === img?.id ? '' : ' ghost')} onClick={() => setImgId(i.id)}>{i.filename.replace(/\.\w+$/, '')}</button>)}
            </div>
          </div>
          <div className="row">
            <span className="note">확대</span>
            {ZOOMS.map(([z, t]) => <button key={z} className="btn ghost" type="button" onClick={() => pickZoom(z)}>{t}</button>)}
            <span className="note">
              {img && isLoaded && <>원본 {img.natural_w}×{img.natural_h}px · <span className={css.zbadge} style={{ color: `var(--${zOk ? 'ok' : 'warn'})` }}>원본 대비 {Math.round(zoom * 100)}%{zOk ? ' (원본 해상도 이상)' : ' (축소 보기)'}</span></>}
            </span>
          </div>
          <div ref={viewRef} className={css.view + (img && isLoaded && zoom >= 2 ? ' ' + css.px : '')}>
            {!fig ? <p className="note" style={{ padding: 12 }}>왼쪽에서 그림을 고르세요.</p>
              : !img ? <p className="note" style={{ padding: 12 }}>그림 {fig.no || ''}의 원본이 아직 없습니다. 위에서 {(fig.source_files || []).join(', ') || '원본 파일'}을 올려 주세요.</p>
              : sig?.err ? <p className="msg bad">{sig.err}</p>
              : sig?.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={sig.url} alt={`그림 ${fig.no} 원본 (${img.natural_w}×${img.natural_h})`} src={sig.url} onLoad={onImgLoad}
                  style={isLoaded ? { width: Math.round(img.natural_w * zoom) + 'px' } : undefined} />
              ) : null}
          </div>
          <div className="row">
            <button className="btn" type="button" disabled={!recOk} title={recTitle || undefined} onClick={record}>지금 보이는 영역을 원본으로 확인함</button>
            <span className="note">{recMsg}</span>
            {sizeWarn && img && isLoaded && <span className="note">{sizeWarn}</span>}
          </div>
          <h3 style={{ margin: '8px 0 0', fontSize: 15 }}>이 그림의 판독 항목 <span className="pill">{figFinds.length}</span></h3>
          <div style={{ display: 'grid', gap: 8 }}>
            {figFinds.length ? figFinds.map(f => {
              const ck = checks.filter(c => c.finding_id === f.id);
              const aiw = f.ai_view_px && img ? ` · AI가 본 폭 ${f.ai_view_px}px (원본의 ${Math.round(f.ai_view_px / img.natural_w * 100)}%)` : '';
              const sel = f.id === find?.id;
              const pick = () => setFindId(f.id);
              return (
                <div key={f.id} className={css.f + (sel ? ' ' + css.sel : '')} tabIndex={0} role="button" aria-pressed={sel} onClick={pick}>
                  <div className="row"><span className={'pill ' + ST[f.status]}>{f.status}</span><span className="pill">{f.category}</span><span className="note">{f.source}{aiw}</span></div>
                  <div className={css.item}>{f.item}</div>
                  {f.verdict_note && <div className="note"><b>판정:</b> {f.verdict_note} {fmt(f.reviewed_at)}</div>}
                  {ck.length > 0 && <div className="note">원본 확인 {ck.length}회 · 최근 {Math.round(ck[0].zoom * 100)}% · 영역 x{ck[0].region.x} y{ck[0].region.y} {ck[0].region.w}×{ck[0].region.h} · {fmt(ck[0].checked_at)}</div>}
                  <div className="row">
                    {DECS.filter(s => s !== f.status).map(s => <button key={s} type="button" className="btn ghost" onClick={e => { e.stopPropagation(); openDecide(f, s); }}>{s}</button>)}
                  </div>
                </div>
              );
            }) : <p className="note">판독 항목이 없습니다.</p>}
          </div>
          <details>
            <summary className="note">항목 추가</summary>
            <form className="form" style={{ marginTop: 8 }} onSubmit={addFind}>
              <label htmlFor="ai">내용</label><input id="ai" required value={ai} onChange={e => setAi(e.target.value)} />
              <label htmlFor="ac">분류</label>
              <select id="ac" value={ac} onChange={e => setAc(e.target.value)}><option>레이블 오기</option><option>캡션 불일치</option><option>판독성</option><option>표기 통일</option><option>본문 연결</option><option>기타</option></select>
              <label htmlFor="as">찾은 곳</label>
              <select id="as" value={as} onChange={e => setAs(e.target.value)}><option>사람</option><option>AI 판독</option></select>
              <label htmlFor="apx">AI가 본 폭(px)</label><input id="apx" type="number" min={1} value={apx} onChange={e => setApx(e.target.value)} placeholder="AI 판독일 때, 판독에 쓴 이미지 폭" />
              <span></span><button className="btn" type="submit">추가</button>
            </form>
          </details>
        </section>
      </div>

      <dialog ref={dd}>
        <form onSubmit={decide} style={{ display: 'grid', gap: 12 }}>
          <h2>{deciding?.status ?? '판정'}</h2>
          <p className="note" style={{ margin: 0 }}>{deciding ? deciding.item + (NEED_ZOOM.includes(deciding.status) ? ' — 원본 해상도 확인 기록이 필요합니다.' : '') : ''}</p>
          <label className="note" htmlFor="dn">판정 이유</label>
          <textarea id="dn" style={{ minHeight: 80 }} required value={dn} onChange={e => setDn(e.target.value)} />
          {dmsg && <div className="msg bad">{dmsg}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" type="button" onClick={() => dd.current?.close()}>닫기</button>
            <button className="btn" type="submit">저장</button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
