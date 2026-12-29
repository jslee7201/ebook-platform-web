/* DOCX(Word) 원고 → 구조화 블록. HWPX 변환기(hwpx.js)와 같은 블록 형식·확신도 규칙을 씁니다.
   - 제목 스타일(Heading 1~4, 제목 1~4)이 있으면 그대로(확신도 '스타일')
   - 없으면 모양으로 추정: 문서 첫 굵은 문단 = 절 제목(높음), 로마 숫자 굵은 제목 = 중제목(높음), 짧은 굵은 문단 = 중제목(중간 → 사람 확인)
   - 번호·글머리 목록, 각주([n] 표시 + 끝에 각주 목록), 표, 문단 속 그림 + 바로 다음 "Figure N." 캡션
   필요: JSZip */
(function (root) {
  const TG = root.TableGrid;
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const el = (e, tag) => [...e.getElementsByTagNameNS(W, tag)];
  const kids = (e, tag) => [...e.children].filter(c => c.namespaceURI === W && c.localName === tag);
  const val = (e, tag) => { const x = e && kids(e, tag)[0]; return x ? (x.getAttributeNS(W, 'val') ?? '') : null; };
  const on = v => v !== null && !/^(0|false|off)$/i.test(v);
  const CAP = /^(Figure|Fig\.?|그림)\s*([\dA-Z]+(?:[.\-]\d+)*)\s*[.:)]?\s*/i;

  async function convert(blob, opt = {}) {
    const chId = opt.chapterId || 'ch';
    const z = await JSZip.loadAsync(blob);
    const xml = async n => z.file(n) ? new DOMParser().parseFromString(await z.file(n).async('string'), 'application/xml') : null;
    const doc = await xml('word/document.xml'); if (!doc) throw new Error('word/document.xml이 없습니다(DOCX가 아님)');
    const styles = await xml('word/styles.xml'), rels = await xml('word/_rels/document.xml.rels'), fnx = await xml('word/footnotes.xml');
    // 스타일 → 제목 단계
    const heading = {}, styleBold = {};
    if (styles) el(styles, 'style').forEach(s => { const id = s.getAttributeNS(W, 'styleId'), nm = (val(s, 'name') || '').toLowerCase();
      const m = nm.match(/^(heading|제목)\s*([1-4])$/) || (id || '').match(/^Heading([1-4])$/); if (m) heading[id] = +(m[2] || m[1]);
      if (nm === 'title') heading[id] = 1;
      const rp = kids(s, 'rPr')[0]; if (rp && on(val(rp, 'b'))) styleBold[id] = true; });
    const rel = {}; if (rels) [...rels.getElementsByTagName('Relationship')].forEach(r => rel[r.getAttribute('Id')] = r.getAttribute('Target'));
    const notes = {}; if (fnx) el(fnx, 'footnote').forEach(f => { const id = f.getAttributeNS(W, 'id'); if (+id > 0) notes[id] = el(f, 't').map(t => t.textContent).join('').trim(); });
    const blocks = [], cnt = {}, images = {}, usedNotes = []; let pendingFig = null, firstDone = false, dropped = 0;
    const add = b => { cnt[b.type] = (cnt[b.type] || 0) + 1; b.id = `${chId}-${b.type}-${String(cnt[b.type]).padStart(3, '0')}`; b.seq = blocks.length + 1; blocks.push(b); return b; };
    async function image(rid) {
      if (images[rid]) return images[rid]; const tg = rel[rid]; if (!tg) return null;
      const path = 'word/' + tg.replace(/^\.?\//, ''); if (!z.file(path)) return null;
      let b = await z.file(path).async('blob'); const ext = (tg.split('.').pop() || '').toLowerCase(); let w = 0, h = 0, outExt = ext;
      try { const bmp = await createImageBitmap(b); w = bmp.width; h = bmp.height;
        if (!['png', 'jpg', 'jpeg'].includes(ext)) { const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(bmp, 0, 0); b = await c.convertToBlob({ type: 'image/png' }); outExt = 'png'; }
        else b = new Blob([b], { type: ext === 'png' ? 'image/png' : 'image/jpeg' }); bmp.close();
      } catch { /* TIFF 등 브라우저가 못 읽는 형식은 원래 형식 그대로 보관 */ }
      images[rid] = { file: `${chId}_${rid}.${outExt === 'jpeg' ? 'jpg' : outExt}`, w, h, blob: b, href: path }; return images[rid];
    }
    // 문단 글자 (각주는 [n], 탭·줄바꿈은 공백), 굵은 글씨 여부
    function runsOf(p) {
      const pStyle = val(kids(p, 'pPr')[0], 'pStyle'); let text = '', boldChars = 0, chars = 0;
      for (const r of el(p, 'r')) {
        const rp = kids(r, 'rPr')[0]; const b = rp ? on(val(rp, 'b')) || (val(rp, 'b') === null && styleBold[pStyle]) : !!styleBold[pStyle];
        for (const c of r.children) {
          if (c.namespaceURI !== W) continue;
          if (c.localName === 't') { text += c.textContent; const n = c.textContent.replace(/\s/g, '').length; chars += n; if (b) boldChars += n; }
          else if (c.localName === 'tab' || c.localName === 'br') text += ' ';
          else if (c.localName === 'footnoteReference') { const id = c.getAttributeNS(W, 'id'); usedNotes.push(id); text += `[${usedNotes.length}]`; }
        }
      }
      return { text: text.replace(/\s+/g, ' ').trim(), bold: chars > 0 && boldChars / chars > 0.9, pStyle };
    }
    const body = kids(doc.documentElement, 'body')[0];
    for (const node of [...body.children]) {
      if (node.namespaceURI !== W) continue;
      if (node.localName === 'tbl') {
        const rows = kids(node, 'tr').map(tr => kids(tr, 'tc').map(tc => el(tc, 't').map(t => t.textContent).join('').trim()));
        // 가로 합침(gridSpan)·세로 합침(vMerge)을 칸 위치로 바꿈
        const cells = [], open = {};
        kids(node, 'tr').forEach((tr, ri) => { let c = 0; for (const tc of kids(tr, 'tc')) {
          const pr = kids(tc, 'tcPr')[0], cs = +(val(pr, 'gridSpan') || 1), vm = pr && kids(pr, 'vMerge')[0], cont = vm && (val(pr, 'vMerge') || 'continue') === 'continue';
          if (cont && open[c]) open[c].rs++;
          else { const x = { ri, r: ri, c, cs, rs: 1, t: kids(tc, 'tbl').length ? el(tc, 't').map(t => t.textContent).join('').trim() : kids(tc, 'p').map(q => el(q, 't').map(t => t.textContent).join('').trim()).filter(Boolean).join('\n') }; cells.push(x); if (vm) open[c] = x; else delete open[c]; }
          c += cs;
        } });
        const cap = rows[0] && rows[0].filter(Boolean).length === 1 && /^(Table|표)\s*\d/i.test(rows[0][0]) ? rows.shift()[0] : '';
        add({ type: 'table', no: (cap.match(/\d+(?:[.\-]\d+)*/) || [''])[0], caption: cap.replace(/^(Table|표)\s*[\d.\-]+\s*[.:]?\s*/i, ''), ...TG.tableOf(cap ? cells.filter(x => x.ri > 0) : cells, rows) }); continue;
      }
      if (node.localName !== 'p') continue;
      const p = node; const pPr = kids(p, 'pPr')[0];
      const blips = [...p.getElementsByTagNameNS(A, 'blip')].map(b => b.getAttributeNS(R, 'embed')).filter(Boolean);
      const { text: t, bold, pStyle } = runsOf(p);
      if (blips.length) { const imgs = []; for (const rid of blips) { const i = await image(rid); if (i) imgs.push(i); }
        if (imgs.length) { const m = t.match(CAP); pendingFig = add({ type: 'figure', no: m ? m[2] : '', caption: m ? t.replace(CAP, '') : '', images: imgs, panels: [] }); if (m) pendingFig = null; }
        if (!t || t.match(CAP)) continue; }
      if (!t) continue;
      if (/^[.\-–—·•]+$/.test(t)) { dropped++; continue; }   // 마침표만 있는 문단 등
      const capM = t.match(CAP);
      if (capM && t.length < 600) {   // 그림 바로 다음의 "Figure N." 문단 = 그 그림의 캡션
        const last = blocks.at(-1);
        if (last && last.type === 'figure' && !last.caption) { last.no = capM[2]; last.caption = t.replace(CAP, ''); pendingFig = null; continue; }
      }
      pendingFig = null;
      const lvl = heading[pStyle];
      if (lvl) { add({ type: 'h' + lvl, no: '', text: t, en: '', infer: { rule: `문단 스타일 '${pStyle}'`, confidence: '스타일' } }); firstDone = true; continue; }
      if (pPr && kids(pPr, 'numPr').length) { add({ type: 'list', text: t }); continue; }
      if (bold && t.length <= 140 && !/[.;,]$/.test(t)) {
        if (!firstDone) { firstDone = true; const clean = t.replace(/^Title\s*:\s*/i, '');
          add({ type: 'h1', no: '', text: clean, en: '', infer: { rule: '문서 첫 굵은 문단 → 절 제목' + (clean !== t ? " ('Title:' 표시 뺌)" : ''), confidence: '높음' } }); continue; }
        if (/^(?:[IVX]{1,5}|\d{1,2})\.\s+\S/.test(t)) { add({ type: 'h2', no: '', text: t, en: '', infer: { rule: '번호 붙은 굵은 문단(I. / 1.) → 중제목', confidence: '높음' } }); continue; }
        add({ type: 'h2', no: '', text: t, en: '', infer: { rule: '짧은 굵은 문단, 마침표 없음 → 중제목(추정)', confidence: '중간' } }); continue;
      }
      firstDone = true;
      add({ type: 'para', text: t });
    }
    usedNotes.forEach((id, i) => { if (notes[id]) add({ type: 'ref', text: `[${i + 1}] ${notes[id]}` }); });
    return { blocks, images: Object.values(images), stats: Object.assign(blocks.reduce((a, b) => (a[b.type] = (a[b.type] || 0) + 1, a), {}), { dropped, footnotes: usedNotes.length }) };
  }
  const api = { convert, version: '1.0' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Docx = api;
})(typeof window !== 'undefined' ? window : globalThis);
