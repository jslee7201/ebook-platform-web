/* 학습서 조판 엔진 (S-03): 브라우저 안에서 Paged.js로 실제 쪽을 나눠 보고 그림 자리를 정합니다.
   시제품 study_layout.py(Edge로 PDF를 만들어 측정)와 같은 규칙:
   - 펼침면 바깥쪽 메모 칸: 왼쪽 쪽은 왼쪽 여백, 오른쪽 쪽은 오른쪽 여백
   - 그림은 첫 인용 문단 뒤가 기본. 인용과 같은 쪽 우선, 안 되면 같은 펼침면(1쪽=오른쪽 홀로)
   - 자리 옮기기(±4블록) × 크기 줄이기(fs1 95mm, fs2 78mm — 78mm 미만 금지), 절·소절 제목은 넘지 않음, 제목 바로 뒤 금지
   - 그림이 쪽 맨 위에서 시작하고 앞쪽 아래가 25mm 넘게 비면 감점 */
(function (root) {
  const PAGED = 'https://cdn.jsdelivr.net/npm/pagedjs@0.4.3/dist/paged.polyfill.js';
  const PX_MM = 96 / 25.4;
  const MEMO_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='144' height='30.236'%3E%3Cline x1='0' y1='29.8' x2='144' y2='29.8' stroke='%23aab3c0' stroke-width='0.8' stroke-dasharray='2 2.4'/%3E%3C/svg%3E\")";
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function memoDims(z) { const W = Math.round(z.w * 0.2), E = 8, G = 6; return { W, E, G, O: E + W + G }; }
  function memoCss(z) {
    const [mt, mo, mb, mi] = z.m, { W, E, O } = memoDims(z);
    const box = side => `@${side}-top{content:'MEMO';vertical-align:top;text-align:${side};width:${W}mm;margin-${side}:${E}mm;padding-top:1.2mm;font-family:"Noto Sans KR",sans-serif;font-size:6pt;letter-spacing:.25em;color:#9aa3b2;border-top:.7pt solid #9aa3b2;background-image:${MEMO_SVG};background-size:${W}mm 8mm;background-repeat:repeat-y;background-position:0 1mm}`;
    return `@page :right{margin:${mt}mm ${O}mm ${mb}mm ${mi}mm;${box('right')}}@page :left{margin:${mt}mm ${mi}mm ${mb}mm ${O}mm;${box('left')}}@page :first{@right-top{content:none;border:0;background:none}}` +
      // 참고문헌은 메모 칸 없이 (본문만 메모)
      `.refs-head,ol.refs{page:refs}@page refs:right{margin:${mt}mm ${mo}mm ${mb}mm ${mi}mm;@right-top{content:none;border:0;background:none}}@page refs:left{margin:${mt}mm ${mi}mm ${mb}mm ${mo}mm;@left-top{content:none;border:0;background:none}}`;
  }
  // 일반(메모 칸 없음) 단행본: 그림·표는 본문 폭 가득(세로로 긴 그림은 본문 높이의 70%까지), 모던 테마는 가벼운 단행본 장식
  function generalCss() {
    const g = '.book:not(.memo)', m = '[data-theme=modern] ' + g;
    return `${g}{--base:10.5pt;--lh:1.6}` +
      `${g} figure{margin:1.3em 0 1.5em;padding:0;background:none;border:0;border-radius:0}` +
      `${g} figure img{width:auto;height:auto;max-width:100%;max-height:150mm;box-shadow:0 0 0 .4pt #c9ced8}` +
      `${g} figure.fs1 img{max-height:92mm}${g} figure.fs2 img{max-height:84mm}` +
      `${g} .figgrid{display:flex;flex-wrap:wrap;justify-content:center;gap:3mm}${g} .figgrid img{width:calc(50% - 1.5mm);max-width:calc(50% - 1.5mm)}` +
      `${g} figcaption{margin-top:.55em;font-size:.8em;text-align:left}${g} .tbl-wrap{margin:1.3em 0}${g} table{font-size:.85em}` +
      `${m} .chap-open{border-bottom:0;padding:0;margin:0 0 2.4em}` +
      `${m} .chap-no{display:inline-block;font-size:.8em;letter-spacing:.32em;color:#fff;background:var(--accent);padding:.3em .7em}` +
      `${m} .chap-open h1{font-size:2.1em;line-height:1.2;margin:.5em 0 0;color:var(--accent)}` +
      `${m} .chap-open h1::after{content:'';display:block;width:22mm;height:1.3mm;background:var(--accent2);margin-top:5mm}` +
      `${m} h2{border-top:0;background:none;color:var(--accent);padding:0 0 .25em;border-bottom:1.2pt solid var(--accent);border-radius:0;font-size:1.3em}` +
      `${m} h3{color:var(--accent2)}${m} figcaption b{color:var(--accent2);margin-right:.3em}` +
      `${m} aside.box{background:var(--quote-bg);border:0;border-left:3px solid var(--accent);border-radius:0}` +
      `[data-theme=modern] .cover{border-bottom-color:var(--accent2)}`;
  }
  // 본문 속 그림 인용 뒤에 측정용 표식. 기본은 한국어 '그림 1.1', 패키지에 cite가 있으면 그 형식(영어 'Figure 1', 'Fig. 2-1')을 장별 그림 번호로
  const citeWrap = (h, pkg, ch) => {
    if (pkg.cite && pkg.cite.pattern) { const re = new RegExp(pkg.cite.pattern + '(?![0-9-])', 'g'); return h.replace(/(>[^<]*)/g, seg => seg.replace(re, (m, n) => `${m}<span class="qc" data-f="${ch.citePrefix || ''}${n}"></span>`)); }
    return h.replace(/(>[^<]*)/g, seg => seg.replace(/그림\s*(\d+\.\d+)(?![\d])/g, (m, no) => `${m}<span class="qc" data-f="${no}"></span>`));
  };

  // 문서 만들기. st = { order: {chId: [blockIndex…]}, sizeCls: {no: 'fs1'|'fs2'}, cut: {chId, upto} }
  function buildHtml(pkg, o, st = {}) {
    const z = pkg.sizes[o.size || 'b5'];
    const css = pkg.css + pkg.page_css[o.size || 'b5'] + (o.memo === 'outer' ? memoCss(z) : generalCss()) + '.qc{display:inline}.book ul.keep{break-inside:avoid}.book li{break-inside:avoid}.book p.tt{letter-spacing:-.008em;word-spacing:-.06em}.book p.tl{letter-spacing:.006em;word-spacing:.08em}';
    const chs = pkg.chapters.map(ch => {
      let idx = (st.order && st.order[ch.id]) || ch.blocks.map((_, i) => i);
      if (st.cut && st.cut.chId === ch.id) idx = idx.slice(0, st.cut.upto);
      const body = idx.map(i => {
        const b = ch.blocks[i]; let h = b.html;
        if (b.tag === 'p' && st.track) { const id = (h.match(/^<p id="([^"]+)"/) || [])[1]; if (id && st.track[id]) h = h.replace('<p id=', `<p class="${st.track[id]}" id=`); }
        if (b.fig && st.sizeCls && st.sizeCls[b.fig]) h = h.replace(/<figure id="fig-([^"]+)" class="/, m => m + st.sizeCls[b.fig] + ' ');
        if (b.tag === 'p' || b.tag === 'aside') h = citeWrap(h, pkg, ch);
        if (b.tag === 'ul' && (h.match(/<li>/g) || []).length <= 6) h = h.replace('<ul class="blist">', '<ul class="blist keep">');   // 짧은 목록은 쪽에서 가르지 않음
        const nx = ch.blocks[idx[idx.indexOf(i) + 1]]; if (b.tag === 'h2' && nx && /^<ol class="refs"/.test(nx.html)) h = h.replace('<h2 ', '<h2 class="refs-head" ');
        return h.replace(/data-file="([^"]+)" src=""/g, (m, f) => { const im = (o.images || {})[f]; if (!im) return `alt-missing="${esc(f)}"`;
          // 측정할 때는 같은 비율의 빈 SVG로 대신함(배치는 크기 비율만 쓰므로 결과가 같고, 큰 그림을 매번 불러오지 않음)
          const src = o.measure ? `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${im.w}' height='${im.h}'/%3E` : im.url;
          return `src="${esc(src)}" width="${im.w}" height="${im.h}"`; });
      }).join('');
      return `<article class="chapter">${ch.header}<div class="flow">${body}</div></article>`;
    }).join('');
    const cover = pkg.lang === 'en' ? `<section class="cover"><h1>${esc(pkg.book_title)}</h1><p>${pkg.chapters.length} sections · web layout</p><p>${esc(pkg.imprint || '')}</p></section>` : `<section class="cover"><h1>${esc(pkg.book_title)}</h1><p>${esc(pkg.chapters.map(c => c.num + '장 ' + c.title).join(', '))} · 웹 조판</p><p>${esc(pkg.imprint || '')}</p></section>`;
    return `<!doctype html><html lang="${esc(pkg.lang || 'ko')}" data-theme="${esc(o.theme || 'medical')}"><head><meta charset="utf-8">${pkg.font_link}<style>${css}</style></head><body><main class="book ${o.memo === 'outer' ? 'memo' : ''}">${cover}${chs}</main></body></html>`;
  }

  // iframe 안에서 쪽 나누기 → 측정
  function render(html, frame, timeoutMs = 90000) {
    return new Promise((resolve, reject) => {
      const id = 'r' + Math.random().toString(36).slice(2);
      const measure = `(${measureInFrame.toString()})`;
      const boot = `<script>window.PagedConfig={auto:true,before:async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));if(document.fonts)await document.fonts.ready;},after:()=>{try{parent.postMessage({__lay:'${id}',m:${measure}()},'*')}catch(e){parent.postMessage({__lay:'${id}',err:String(e)},'*')}}};<\/script><script src="${PAGED}"><\/script>`;
      const t = setTimeout(() => { removeEventListener('message', on); reject(new Error('쪽 나누기 시간 초과')); }, timeoutMs);
      function on(e) { if (e.data && e.data.__lay === id) { clearTimeout(t); removeEventListener('message', on); e.data.err ? reject(new Error(e.data.err)) : resolve(e.data.m); } }
      addEventListener('message', on);
      frame.srcdoc = html.replace('</head>', boot + '</head>');
    });
  }
  // (iframe 안에서 실행됨)
  function measureInFrame() {
    const PX = 96 / 25.4; const pages = [...document.querySelectorAll('.pagedjs_page')];
    const F = {}, C = {}, gaps = [];
    pages.forEach((pg, i) => {
      const area = pg.querySelector('.pagedjs_page_content'); const ar = area.getBoundingClientRect();
      let maxB = ar.top;
      area.querySelectorAll('.flow > *, .chap-open, .cover').forEach(el => { const r = el.getBoundingClientRect(); if (r.height > 0) maxB = Math.max(maxB, r.bottom); });
      gaps.push((ar.bottom - maxB) / PX);
      area.querySelectorAll('figure[id^="fig-"]').forEach(f => { const no = f.id.slice(4); if (!(no in F)) F[no] = [i, (f.getBoundingClientRect().top - ar.top) / PX]; });
      area.querySelectorAll('.qc').forEach(q => { const no = q.dataset.f; if (!(no in C)) C[no] = i; });
    });
    // 쪽 끝에서 내용이 어떻게 끊기는지 (마지막 쪽은 제외). turn = 오른쪽 쪽 → 넘겨야 이어짐
    const T = []; const lp = document.querySelector('.flow > p'); const lh = lp ? parseFloat(getComputedStyle(lp).lineHeight) || 20 : 20;
    const vis = pg => [...pg.querySelectorAll('.pagedjs_page_content .flow > *')].filter(e => e.getBoundingClientRect().height > 0 && !e.classList.contains('qc'));
    pages.forEach((pg, i) => {
      if (i >= pages.length - 1) return;
      const els = vis(pg), last = els[els.length - 1]; if (!last) return;
      const turn = pg.classList.contains('pagedjs_right_page'), tg = last.tagName.toLowerCase(), split = last.hasAttribute('data-split-to');
      const add = k => T.push({ page: i, turn, k, text: (last.textContent || '').trim().slice(-70) });
      if (/^h[2-4]$/.test(tg)) add('heading');
      else if (split) {
        if (tg === 'aside') add('box'); else if (tg === 'ul' || tg === 'ol') add('list'); else if (tg === 'div' || tg === 'table') add('table');
        else if (tg === 'p') { const nf = vis(pages[i + 1])[0];
          if (last.getBoundingClientRect().height < lh * 1.6) add('orphan');
          else if (nf && nf.hasAttribute('data-split-from') && nf.getBoundingClientRect().height < lh * 1.6) add('widow');
          else if (turn && !/[.!?:;"”’)]$/.test((last.textContent || '').trim())) add('sentence'); }
      }
    });
    const P = pages.map(pg => vis(pg).filter(e => e.tagName === 'P' && e.id).map(e => e.id));
    return { F, C, gaps, T, P, pages: pages.length };
  }

  const spread = i => Math.floor((i + 1) / 2);
  // 쪽 끝 끊김 점수 [펼침면 안(왼→오른쪽), 쪽 넘김(오른쪽→다음 쪽)]. 넘김 자리를 그림 같은 쪽(0)·같은 펼침면(1)보다 앞세움
  const TW = { heading: [4, 6], box: [1.5, 5], table: [1.5, 5], list: [1, 3], orphan: [2, 3], widow: [2, 3], sentence: [0, .5] };
  const TL = { heading: '쪽 아래 소제목', box: '상자가 갈라짐', table: '표가 갈라짐', list: '목록이 갈라짐', orphan: '문단 첫 줄만 남음', widow: '문단 끝 한 줄이 넘어감', sentence: '문장이 넘김에서 끊김' };
  const turnScore = (m, lo, hi) => (m.T || []).filter(t => t.page >= lo && t.page <= hi).reduce((s, t) => s + TW[t.k][t.turn ? 1 : 0], 0);
  function turnReport(m) { return (m.T || []).filter(t => TW[t.k][t.turn ? 1 : 0] > 0).map(t => ({ page: t.page + 1, next: t.page + 2, turn: t.turn, kind: t.k, label: TL[t.k], weight: TW[t.k][t.turn ? 1 : 0], text: t.text })); }
  function scoreFig(no, m) {
    if (!(no in m.F)) return [999, {}];
    const [fp, fy] = m.F[no]; const info = { fig_page: fp + 1 }; let s;
    if (!(no in m.C)) { s = 0; info.same = '인용 없음'; }
    else { const cp = m.C[no]; info.cite_page = cp + 1;
      if (fp === cp) s = 0; else if (spread(fp) === spread(cp)) s = 1; else s = 10 + Math.abs(fp - cp) + (fp < cp ? .5 : 0);
      info.same = fp === cp ? '같은 쪽' : spread(fp) === spread(cp) ? '같은 펼침면' : '떨어짐'; }
    if (fy < 12 && fp > 0) { const g = m.gaps[fp - 1] || 0; info.gap_before_mm = Math.round(g); if (g > 25) s += (g - 25) / 25; }
    return [s, info];
  }

  // 편집자가 고정한 그림: pin = { after: 패키지 블록 번호(이 블록 뒤에 둠), size: ''|'fs1'|'fs2' }
  function applyPin(order, ch, no, pin) {
    const fi = order.findIndex(i => ch.blocks[i].fig === no); if (fi < 0) return order;
    const fig = order[fi], rest = order.slice(0, fi).concat(order.slice(fi + 1));
    let k = rest.indexOf(pin.after); if (k < 0) return order;
    k++; while (k < rest.length && ch.blocks[rest[k]].fig && ch.blocks[rest[k]].fig < no) k++;   // 같은 자리 앞 그림 뒤로
    return rest.slice(0, k).concat([fig], rest.slice(k));
  }
  // 지금 배치에서 그림이 어느 블록 뒤에 있는지 (고정할 때 저장하는 값)
  function pinOf(st, ch, no) {
    const order = (st.order && st.order[ch.id]) || ch.blocks.map((_, i) => i); const fi = order.findIndex(i => ch.blocks[i].fig === no);
    let j = fi - 1; while (j >= 0 && ch.blocks[order[j]].fig) j--;
    return { after: j >= 0 ? order[j] : -1, size: (st.sizeCls && st.sizeCls[no]) || '' };
  }
  // 그림을 한 블록 앞·뒤로 (다른 그림은 건너뜀). 넘은 제목이 있으면 알려 줌
  function nudge(st, ch, no, dir) {
    const order = [...((st.order && st.order[ch.id]) || ch.blocks.map((_, i) => i))]; const fi = order.findIndex(i => ch.blocks[i].fig === no);
    let t = fi + dir; while (t >= 0 && t < order.length && ch.blocks[order[t]].fig) t += dir;
    if (t < 0 || t >= order.length) return { st, crossed: null };
    const [fig] = order.splice(fi, 1); order.splice(t, 0, fig);
    const crossed = ['h2', 'h3', 'h4'].includes(ch.blocks[order[dir > 0 ? t - 1 : t + 1]]?.tag) ? ch.blocks[order[dir > 0 ? t - 1 : t + 1]].tag : null;
    return { st: { ...st, order: { ...st.order, [ch.id]: order } }, crossed };
  }
  function evaluate(pkg, m) { return pkg.chapters.flatMap(ch => ch.blocks.filter(b => b.fig).map(b => ({ figure: b.fig, ...scoreFig(b.fig, m)[1] }))); }

  async function optimize(pkg, o, frame, onProgress = () => {}, pins = {}) {
    const st = { order: {}, sizeCls: {} }; const report = []; let trials = 0;
    const SPEN = { '': 0, fs1: .2, fs2: .5 };
    for (const ch of pkg.chapters) {
      st.order[ch.id] = ch.blocks.map((_, i) => i);
      const figNos = ch.blocks.filter(b => b.fig).map(b => b.fig);
      for (const no of figNos) {
        const tag = i => ch.blocks[i].tag, isH = (i, set) => set.includes(tag(i));
        const trial = async (order, sc) => {
          const k = order.findIndex(i => ch.blocks[i].fig === no);
          const s2 = { order: { ...st.order, [ch.id]: order }, sizeCls: { ...st.sizeCls }, cut: { chId: ch.id, upto: k + 13 } };
          if (sc) s2.sizeCls[no] = sc; else delete s2.sizeCls[no];
          trials++; onProgress({ figure: no, trials });
          const m = await render(buildHtml(pkg, { ...o, measure: true }, s2), frame); const [fs, inf] = scoreFig(no, m);
          const pg = [inf.fig_page, inf.cite_page].filter(x => x != null).map(x => x - 1); if (!pg.length) return [fs, inf];
          const ts = turnScore(m, Math.min(...pg) - 1, Math.min(Math.max(...pg) + 1, m.pages - 3)); inf.turn_score = ts;
          return [fs + ts, inf];
        };
        if (pins[no]) {   // 편집자가 고정한 그림은 찾지 않고 그 자리·크기 그대로
          const ord = applyPin(st.order[ch.id], ch, no, pins[no]); const sc = pins[no].size || '';
          const [, inf] = await trial(ord, sc);
          st.order[ch.id] = ord; if (sc) st.sizeCls[no] = sc; else delete st.sizeCls[no];
          report.push({ figure: no, shift: 0, pinned: true, size: sc || '원래 크기', ...inf }); continue;
        }
        const cur0 = st.order[ch.id];
        const [bs, bi] = await trial(cur0, st.sizeCls[no] || '');
        let best = { s: bs, d: 0, sc: '', order: cur0, info: bi };
        if (bs >= 1) {
          const k0 = cur0.findIndex(i => ch.blocks[i].fig === no); const fig = cur0[k0];
          const others = cur0.slice(0, k0).concat(cur0.slice(k0 + 1));
          const prevFig = Math.max(-1, ...others.slice(0, k0).map((i, j) => ch.blocks[i].fig ? j : -1));
          const cands = [];
          for (const sc of ['', 'fs1', 'fs2']) for (const d of (sc ? [0] : []).concat([-1, 1, -2, 2, 3, -3, 4, -4])) {
            if (!sc && d === 0) continue; const pos = k0 + d;
            if (pos <= prevFig || pos > others.length) continue;
            if (pos > 0 && isH(others[pos - 1], ['h2', 'h3', 'h4'])) continue;           // 제목 바로 뒤 금지
            const [lo, hi] = [Math.min(pos, k0), Math.max(pos, k0)]; const between = others.slice(lo, hi);
            if (between.some(i => isH(i, ['h2', 'h3']))) continue;                       // 절·소절 제목은 넘지 않음
            const x4 = between.some(i => isH(i, ['h4']));                                 // 세부 제목은 같은 펼침면이 될 때만
            cands.push({ order: others.slice(0, pos).concat([fig], others.slice(pos)), sc, d, x4 });
          }
          cands.sort((a, b) => Math.abs(a.d) * .15 + SPEN[a.sc] - (Math.abs(b.d) * .15 + SPEN[b.sc]));
          for (const c of cands) {
            const pen = Math.abs(c.d) * .15 + SPEN[c.sc], cur = best.s + Math.abs(best.d) * .15 + SPEN[best.sc];
            if (pen >= cur) break;
            const [s, inf] = await trial(c.order, c.sc);
            if (c.x4 && s - (inf.turn_score || 0) >= 3) continue;
            if (s + pen < cur) best = { s, d: c.d, sc: c.sc, order: c.order, info: inf };
            if (s < 1) break;
          }
        }
        st.order[ch.id] = best.order; if (best.sc) st.sizeCls[no] = best.sc; else delete st.sizeCls[no];
        report.push({ figure: no, shift: best.d, size: best.sc || '원래 크기', ...best.info });
      }
    }
    // 2단계 줄 조정: 쪽 끝 문제 자리마다, 그 쪽(과 같은 펼침면 왼쪽 쪽)의 문단 하나를 자간·낱말 간격을 아주 조금 좁히거나(tt) 넓혀(tl)
    // 한 줄을 당기거나 밀어 봄. 전체 점수(쪽 끝 + 그림)가 줄 때만 받아들임. 고정한 그림이 있는 쪽도 그림 자리는 바꾸지 않음
    st.track = {}; const track = [];
    const total = m => turnScore(m, 0, m.pages) + evaluate(pkg, m).reduce((a, f) => a + scoreFig(f.figure, m)[0], 0);
    let cm = await render(buildHtml(pkg, { ...o, measure: true }, st), frame); trials++; let cs = total(cm);
    const tried = new Set();
    for (let guard = 0; guard < 40; guard++) {
      const iss = (cm.T || []).filter(t => TW[t.k][t.turn ? 1 : 0] > 0 && !tried.has(t.page + t.k)).sort((a, b) => TW[b.k][b.turn ? 1 : 0] - TW[a.k][a.turn ? 1 : 0] || a.page - b.page)[0];
      if (!iss) break; tried.add(iss.page + iss.k);
      const pgs = iss.turn && iss.page > 0 ? [iss.page, iss.page - 1] : [iss.page];
      const ids = pgs.flatMap(i => [...(cm.P[i] || [])].reverse()).filter(id => !st.track[id]).slice(0, 4);
      let done = false;
      for (const id of ids) { for (const cls of ['tt', 'tl']) {
        const s2 = { ...st, track: { ...st.track, [id]: cls } }; trials++; onProgress({ figure: `줄 조정 ${iss.page + 1}쪽`, trials });
        const m2 = await render(buildHtml(pkg, { ...o, measure: true }, s2), frame); const sc = total(m2);
        if (sc < cs - .01) { st.track = s2.track; cm = m2; track.push({ page: iss.page + 1, kind: iss.k, para: id, cls, gain: +(cs - sc).toFixed(2) }); cs = sc; done = true; break; }
      } if (done) break; }
    }
    // 최종 확인: 전체를 한 번 더 나눠 그림-인용 쪽을 다시 잼
    const m = await render(buildHtml(pkg, { ...o, measure: true }, st), frame); trials++;
    const final = evaluate(pkg, m);
    return { state: st, report, final, turns: turnReport(m), track, pages: m.pages, trials };
  }
  const api = { buildHtml, generalCss, turnReport, turnScore, render, optimize, memoCss, scoreFig, applyPin, pinOf, nudge, evaluate, version: '1.7', PAGED };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LayoutEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
