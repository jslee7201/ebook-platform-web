// 기존 web/pkgbuild.js(1.2)를 모듈로 옮긴 것. 기존 사이트를 닫을 때까지 두 파일을 같이 고칩니다.
/* 조판 원고 패키지를 사이트 안에서 만들기 (구조화 블록 + 그림 대장 + 영상 QR)
   - 원고(구조화 블록) 하나 = 장(섹션) 하나. 첫 h1이 장 제목
   - 그림은 그림 대장에서: 이미지 그림은 <figure>, 문서형 그림(box_text)은 본문 상자. 장 안에서 처음 인용한 문단 뒤에 둠(조판 엔진이 다시 조정)
   - 영상은 처음 인용한 문단 뒤에 QR 상자(QR 이미지 + 제목·설명·길이)
   - 인용 형식: 영어 'Figure 1', 'Fig. 2', 'Figure 2-1' / 한국어 '그림 1.1' */
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const EN_CSS = `
html[lang=en]{--body-font:"Noto Serif","Noto Serif SC","Noto Serif KR",Georgia,serif;--head-font:"Noto Sans","Noto Sans SC","Noto Sans KR",sans-serif}
html[lang=en] .book p{text-align:justify;hyphens:auto;word-break:normal;overflow-wrap:break-word}
.book p.dialog{font-family:var(--dialog-font,"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif)}
html[lang=en] .book p.dialog{font-family:"Noto Sans","Noto Sans KR",sans-serif}
.book ul.blist{margin:.4em 0 .8em;padding-left:1.4em}.book ul.blist li{margin:.2em 0}
.book aside.textfig{break-inside:auto;font-size:.9em;white-space:normal}.book aside.textfig p{text-indent:0;margin:.25em 0}
.book aside.video{display:grid;grid-template-columns:27mm 1fr;gap:4mm;align-items:center;break-inside:avoid}
.book aside.video img{width:27mm;height:27mm;display:block}
.book aside.video .vt{font-family:var(--head-font);font-weight:700;color:var(--accent)}
.book aside.video .vs{font-size:.85em;color:var(--muted)}
.book .chap-open .by{display:block;font-size:.55em;font-weight:400;color:var(--muted);margin-top:.4em}`;
  const SPLIT_CSS = `
.book>.cover p:first-of-type{display:none}
.book .scene-break{text-align:center;text-indent:0;margin:1.2em 0;letter-spacing:.4em;color:var(--muted)}
.book .part-open{text-align:center;padding-top:30%;break-before:page;break-after:page}
.book .part-open h1{margin-top:.4em}
.book .fn{font-size:.82em;line-height:1.5;color:var(--muted);text-indent:0;margin:.3em 0}
.book .figcap-missing{font-size:.85em;color:var(--muted);text-indent:0}`;
  const FRONT_CSS = `
.book .front-open{display:none}
.book figure.fullpage{break-before:page;break-inside:avoid;margin:0;text-align:center}
.book figure.fullpage img{display:block;margin:0 auto;width:100%;height:auto;object-fit:contain;max-height:calc(var(--pagedjs-pagebox-height, 225mm) - var(--pagedjs-margin-top, 20mm) - var(--pagedjs-margin-bottom, 20mm) - 10mm)}
.book:not(.memo) figure.fullpage img{width:100%;height:auto;object-fit:contain;max-height:calc(var(--pagedjs-pagebox-height, 225mm) - var(--pagedjs-margin-top, 20mm) - var(--pagedjs-margin-bottom, 20mm) - 10mm)}
.book article.chapter:has(> .front-open){break-before:left}
.book figure#front-1{break-before:auto}`;
  const EN_FONTS = '<link href="https://fonts.googleapis.com/css2?family=Noto+Sans:wght@400;600;700&family=Noto+Serif:wght@400;700&family=Noto+Sans+SC:wght@400;700&family=Noto+Serif+SC:wght@400;700&display=swap" rel="stylesheet">';

  // fig.no 'S2-F1' → 장 2, 본문 표기 '1' / 'S3-F2-4' → '2-4'
  const figParts = no => { const m = String(no).match(/^S(\d+)-F(.+)$/); if (m) return { ch: +m[1], n: m[2] }; const k = String(no).trim().match(/^(\d+)\.\d+$/); return k ? { ch: +k[1], n: k[0] } : null; };   // '2.1' → 장 2, 본문 표기 '2.1'
  const citeRe = lang => lang === 'en' ? /(?:Figure|Fig\.?)\s*(\d+(?:-\d+)?)/g : /그림\s*(\d+\.\d+)/g;
  const videoRe = /\bVideo\s*(\d+)\b/g;
  // [그림 N-M] 설명 줄: lib/pdffigures.ts의 parseCaption·normNo와 같은 규칙(엔진은 lib ts를 import하지 않으므로 복제, 시험으로 맞춤)
  const CAPTION_RE = /^\s*\[그림\s+(.+?)\]\s*(.*)$/;
  const normNo = s => String(s).trim().replace(/[–—]/g, '-').replace(/\s+/g, ' ');
  const CAPTION_PLAIN = /^\s*(?:그림|Fig(?:ure|\.)?)\s*(\d+(?:[.-]\d+)*)\.?(?:\s+(.*))?$/i;   // '그림 1.1 …': 그림 설명(caption) 블록에만
  const parseCaption = (text, type) => { const line = String(text ?? '').split(/\r?\n/)[0], m = CAPTION_RE.exec(line) || (type === 'caption' ? CAPTION_PLAIN.exec(line) : null); if (!m) return null; const no = normNo(m[1]); return no ? { no, caption: (m[2] ?? '').trim() } : null; };
  // 표 제목 줄(표 위). 원고에 'Table'로 적힌 표는 한국어 책에서도 Table로
  const TABLE_CSS = '\n.book .tbl-cap{break-after:avoid;break-inside:avoid}.book td .nw{white-space:nowrap}';
  // 표 제목·머리줄이 쪽 맨 아래에 홀로 남지 않게 첫 줄과 붙임. 스타일시트의 break-after는 Paged.js가 걷어 가 표 안에서 듣지 않으므로 태그에 직접 씀
  const KEEP = ' style="break-after:avoid"';
  const keepHead = h => h.replace('<div class="tbl-cap">', `<div class="tbl-cap"${KEEP}>`).replace(/<thead>.*?<\/thead>/s, t => t.replace('<thead>', `<thead${KEEP}>`).replace(/<tr>/g, `<tr${KEEP}>`));
  // 표 너비로 합친 묶음 제목 줄은 다음 줄과 함께 나뉘지 않는 tbody로. 합친 칸이 있는 표에서 Paged.js는 그리다 만 줄이 넘치면
  // 같은 tbody의 앞줄에서 끊으므로, 같은 tbody에 두면 묶음 제목 줄만 남을 수 있음. 여러 줄에 걸친 칸은 걸친 줄까지 함께 넣음
  const isGroup = r => /^<tr><td colspan="\d+">(?:(?!<\/td>).)*<\/td><\/tr>$/s.test(r);
  const reach = r => Math.max(1, ...[...r.matchAll(/ rowspan="(\d+)"/g)].map(m => +m[1]));
  const tbodies = rows => {
    const out = []; let plain = [];
    const flush = () => { if (plain.length) out.push(`<tbody>${plain.join('')}</tbody>`); plain = []; };
    for (let i = 0; i < rows.length; i++) {
      let j = i; while (j < rows.length && isGroup(rows[j])) j++;
      if (j === i || j === rows.length) { plain.push(rows[i]); continue; }
      let end = j; for (let k = j; k <= end && k < rows.length; k++) end = Math.max(end, k + reach(rows[k]) - 1);
      flush(); out.push(`<tbody style="break-inside:avoid">${rows.slice(i, end + 1).map((r, k) => i + k < j ? r.replace('<tr>', `<tr${KEEP}>`) : r).join('')}</tbody>`); i = end;
    }
    flush(); return out.join('') || '<tbody></tbody>';
  };
  const tblCap = (b, lang) => {
    const m = b.meta || {}, no = String(m.no ?? '').trim(), cap = String(m.caption ?? '').trim();
    const label = no ? `<b>${lang === 'en' || /^\s*Table\b/i.test(b.text || '') ? 'Table' : '표'} ${esc(no)}</b>` : '';
    return label || cap ? `<div class="tbl-cap">${[label, esc(cap)].filter(Boolean).join(' ')}</div>` : '';
  };
  const H4_CSS = '\n.book h4{break-after:avoid}';   // 세부 제목이 쪽 맨 아래에 홀로 남지 않게(h2·h3은 템플릿에 있음)
  const NUM_LIST_CSS = '\n.book ul.blist.numbered{list-style:none;padding-left:0}.book ul.blist.numbered li{padding-left:2em;text-indent:-2em}';
  const NUM_ITEM = /^\s*(?:\d{1,3}[.)]|\[\d{1,3}\])\s+\S/;   // 글에 번호가 이미 있는 항목(참고문헌 등)
  // 표 칸: 합친 칸 위치(meta.grid)가 있으면 그대로, 없으면 줄 그대로(한 칸짜리 줄·묶음 제목 줄만 표 너비로)
  // 인용 번호와 제곱을 위 글자로(esc한 글에 씀). '…이다.13' '…).8,9'처럼 한글·닫는 괄호·따옴표·% 뒤 마침표에 붙은 번호와, 'mm2' 'mm15'처럼 단위에 붙은 숫자만
  const SUP_CSS = '\n.book sup{font-size:.68em;line-height:0;vertical-align:baseline;position:relative;top:-.42em}';
  // 원고에 위첨자 글자(²⁰)로 적힌 번호도 같은 모양으로(글꼴마다 ²와 ⁰의 크기가 다름)
  const SUP_CH = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const sup = h => h.replace(/[⁰¹²³⁴-⁹]+/g, m => `<sup>${[...m].map(c => SUP_CH.indexOf(c)).join('')}</sup>`).replace(/((?:[가-힣)”’%>]|&quot;)\.)(\d{1,3}(?:[-–,]\d{1,3})*)(?=\s|<|$)/g, '$1<sup>$2</sup>').replace(/((?<![A-Za-z])[mckμµ]m|\/m)(\d{1,2})(?!\d)/g, '$1<sup>$2</sup>');
  // 'O: … I: …', '길이: … 남: … 여: …'처럼 이름표로 시작하는 칸은 이름표마다 줄을 바꿈(PDF에서 줄이 이어 붙은 칸)
  const labelLines = t => { const s = String(t ?? ''); return /\n/.test(s) || !/^\s*[가-힣A-Z]{1,6}:\s/.test(s) ? s : s.replace(/\s+(?=[가-힣A-Z]{1,6}:\s)/g, '\n'); };
  // '길이: 65.6 ± 3.8 mm'처럼 이름표가 붙은 짧은 수치는 꺾지 않음: 브라우저가 그만큼 칸을 넓혀 줌
  const noWrap = h => { const t = h.replace(/<[^>]+>/g, ''); return t.length <= 24 && /^\s*[가-힣A-Z]{1,6}:\s.*\d/.test(t) ? `<span class="nw">${h}</span>` : h; };
  const cell = (tag, t, cs = 1, rs = 1) => `<${tag}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}>${sup(esc(labelLines(t))).split('\n').map(noWrap).join('<br/>')}</${tag}>`;
  const tr = cells => `<tr>${cells.join('')}</tr>`;
  function tableHtml(m) {
    const g = Array.isArray(m.grid) && m.grid.length ? m.grid : null, head = m.head || [], rows = m.rows || [];
    if (g) {
      let h = 1; for (let r = 0; r < h && r < g.length; r++) for (const c of g[r]) if (!c.hid) h = Math.max(h, r + (c.rs || 1));   // 두 줄에 걸친 머리줄
      if (h >= g.length) h = 1;
      const line = tag => r => tr(r.filter(c => !c.hid).map(c => cell(tag, c.t, c.cs, c.rs)));
      return `<table><thead>${g.slice(0, h).map(line('th')).join('')}</thead>${tbodies(g.slice(h).map(line('td')))}</table>`;
    }
    const W = Math.max(head.length, ...rows.map(r => r.length));
    const row = r => W > 1 && (r.length === 1 || (W > 2 && r.length === W && r[0] && r.slice(1).every(x => !x))) ? tr([cell('td', r[0], W)]) : tr(r.map(x => cell('td', x)));
    return `<table>${head.length ? `<thead>${tr(head.map(x => cell('th', x)))}</thead>` : ''}${tbodies(rows.map(row))}</table>`;
  }
  // 칸 수가 모자란데 합친 칸 위치를 모르는 표(칸이 밀릴 수 있음)
  const uneven = m => !(Array.isArray(m.grid) && m.grid.length) && (m.rows || []).some(r => r.length > 1 && r.length < Math.max((m.head || []).length, ...m.rows.map(x => x.length)));
  // 한글 원고의 굵은 글씨 표시(<b>…</b>)만 살림. 짝이 맞지 않으면(편집 중 잘림) 표시를 뺌
  const rich = t => {
    const s = String(t ?? '').replace(/<b(?=[^>a-z])(?!>)/gi, '\u0001'), tags = s.match(/<\/?b>/g) || [];   // 'a<b 와' 같은 부등호는 건드리지 않음
    const ok = tags.length % 2 === 0 && tags.every((x, i) => x === (i % 2 ? '</b>' : '<b>'));
    return sup(esc(ok ? s : s.replace(/<\/?b>/g, '')).replace(/&lt;(\/?)b&gt;/g, '<$1b>')).replace(/\u0001/g, '&lt;b');
  };
  // 제목: 끝의 영문 병기(meta.en)는 작게
  const headText = b => { const t = b.text || '', en = (b.meta && b.meta.en) || ''; return en && t.length > en.length && t.endsWith(en) ? `${esc(t.slice(0, -en.length).trim())} <span class="en" lang="en">${esc(en)}</span>` : esc(t); };
  // 상자(1×1 표): '종류∥제목 ・항목 ・항목'. 나누는 규칙은 hwpx.js와 같음(편집 지시문을 뺀 글이 기준이라 글에서 다시 나눔)
  function boxHtml(b, id) {
    const body = b.text || '', [kind, rest] = body.includes('∥') ? [body.slice(0, body.indexOf('∥')).trim(), body.slice(body.indexOf('∥') + 1).trim()] : ['', body.trim()];
    const m = rest.match(/^(핵심 요약\s*Key Note|[^・·•]{2,60}?[A-Za-z][A-Za-z ,\-]+?)(?=\s{2}|・|·|•|\s*$)/), title = m ? m[1].trim() : '';
    const tail = rest.slice(m ? m[0].length : 0).trim(), items = tail.split(/^\s*[·•・]\s*|(?<=[.다)])\s*[·•・]\s*/).map(x => x.trim()).filter(Boolean);
    const cls = /핵심 요약/.test(kind || title) ? ' kn' : /상식/.test(kind) ? ' sg' : '';
    const head = kind || title ? `<div class="bxt">${[kind && `<small>${esc(kind)}</small>`, esc(title)].filter(Boolean).join(' ')}</div>` : '';
    return `<aside class="box${cls}" role="note" id="${esc(id)}">${head}${/^[·•・]/.test(tail) ? `<ul>${items.map(x => `<li>${rich(x)}</li>`).join('')}</ul>` : tail ? `<p>${rich(tail)}</p>` : ''}</aside>`;
  }
  const mmss = s => s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  function build({ template, book, lang = 'en', chapters, figures, videos, qrBase, layout }) {
    const used = new Set();
    const placedNos = new Set(), foundNos = new Set(), plainChNos = new Set();   // 설명 줄 자리에 놓인 그림 번호(정규화) / 장 안 나눈 장 번호
    const untitled = [];   // 장 제목이 원고에 없어 번호만 넣은 장
    const outCh = chapters.map((c, ci) => {
      const chNo = c.no ?? ci + 1;
      // 번호 붙은 절(2.1, 2.2 …)이 여럿인 원고: h1은 절 제목이고 장 제목은 원고에 없음 → 제목 단계를 하나씩 내리고 장 제목은 '2장'
      const h1s = c.blocks.filter(b => b.type === 'h1'), sections = c.kind == null && c.chapLabel === undefined && c.title == null && h1s.length > 1 && /^\s*\d+\.\d+(?!\d)/.test(h1s[0].text || '');
      const head = sections ? undefined : h1s[0];
      const hTag = t => (sections ? { h1: 'h2', h2: 'h3' }[t] || t : t === 'h1' ? 'h2' : t);
      // 장 번호 표식(SECTION n)과 겹치는 제목 앞 'Section 1.' 'Section II:'는 화면에서만 뺌(원고는 그대로)
      const split = c.kind != null || c.chapLabel !== undefined || c.title != null;   // 장 나누기를 거친 장
      const title = c.title != null ? c.title : head ? head.text.replace(/^\s*Section\s+(?:\d+|[IVX]+)\s*[.:]\s*/i, '') : sections ? (lang === 'en' ? `Chapter ${chNo}` : `${chNo}장`) : `Section ${chNo}`;
      if (sections) untitled.push(title);
      const figs = split ? [] : figures.filter(f => { const p = figParts(f.no); return p && p.ch === chNo; });   // 장을 나눈 장은 설명 줄 자리만
      const vids = videos.filter(v => (v.section || '').replace(/\D/g, '') === String(chNo));
      const placedF = new Set(), placedV = new Set(), byCite = [], moved = new Set();   // byCite: 그림 설명 블록 자리에 놓은 그림
      const out = [];
      const push = (tag, html, fig) => out.push({ tag, html, fig: fig || null });
      let list = null, refs = null;
      const flushRefs = () => { if (refs) { push('ol', `<ol class="refs">${refs.map(t => `<li>${esc(t)}</li>`).join('')}</ol>`); refs = null; } };
      const flushList = () => { if (list) { push('ul', `<ul class="blist${list.every(t => NUM_ITEM.test(t || '')) ? ' numbered' + (list.length <= 6 ? ' keep' : '') : ''}">${list.map(t => `<li>${NUM_ITEM.test(t || '') ? esc(t) : sup(esc(t))}</li>`).join('')}</ul>`); list = null; } };
      const figHtml = f => {
        const p = figParts(f.no), label = (lang === 'en' ? 'Figure ' : '그림 ') + p.n;
        if (f.box_text) {   // 문서형 그림 → 상자
          // 원문의 강제 줄바꿈 정리: 소문자로 시작하는 줄은 앞 줄에 이어 붙임
          const lines = []; for (const t of f.box_text.split('\n').filter(Boolean)) { if (lines.length && /^[a-z(]/.test(t)) lines[lines.length - 1] += ' ' + t; else lines.push(t); }
          const paras = lines.map(t => `<p>${esc(t)}</p>`).join('');
          return { tag: 'aside', html: `<aside class="box textfig" role="note" id="fig-${esc(f.no)}"><div class="bxt"><small>${esc(label)}</small>${esc(f.caption || '')}</div>${paras}</aside>`, fig: null };
        }
        const files = f.source_files || []; if (!files.length) return null;
        const imgs = files.map(fn => `<img data-file="${esc(fn)}" src="" alt="${esc(label + ' ' + (f.caption || ''))}"/>`).join('');
        const body = files.length > 1 ? `<div class="figgrid">${imgs}</div>` : imgs;
        return { tag: 'figure', html: `<figure id="fig-${esc(f.no)}" class="wide">${body}<figcaption><b>${esc(label)}</b> ${esc(f.caption || '')}</figcaption></figure>`, fig: f.no };
      };
      const vidHtml = v => `<aside class="box video" role="note" id="vid-${esc(v.code)}"><img src="${esc(qrBase + v.code + '.png')}" alt="QR code for ${esc(v.label)}"/><div><div class="vt">${esc(v.label)}. ${esc(v.title)}</div><div>${esc(v.description || '')}</div><div class="vs">${v.duration_sec ? 'Running time ' + mmss(v.duration_sec) + ' · ' : ''}Scan the QR code to watch.</div></div></aside>`;
      if (!split) plainChNos.add(chNo);
      for (const b of c.blocks) {
        if (b === head) continue;
        if (b.type === 'ref' && !/^\s*(?:\[\d+\]|\d+[.)])/.test(b.text || '')) { flushList(); (refs ||= []).push(b.text || ''); continue; }   // 번호 없는 참고문헌 → 번호 목록
        flushRefs();
        if (b.type === 'skip') continue;   // PDF 원고에서 뺀 줄
        if (split && (b.type === 'caption' || b.type === 'para' || b.type === 'dialog' || b.type === 'label' || b.type === 'h2' || b.type === 'h3')) {   // [그림 N-M] 설명 줄 자리에 그림
          const cap = parseCaption(b.text, b.type);
          if (cap) {
            flushList();
            const f = figures.find(x => normNo(x.no) === cap.no), files = f && f.source_files || [];
            // 배치되는 <figure>의 id는 옛 길과 같이 fig-{원래 번호}(layoutengine이 id.slice(4)로 fig를 찾음). 아래 sanitized id는 설명 없는 문단용
            const fid = 'fig-' + cap.no.replace(/[^\p{L}\p{N}-]/gu, '_');
            if (f) foundNos.add(cap.no);
            if (files.length && !placedNos.has(cap.no)) {
              const label = (lang === 'en' ? 'Figure ' : '그림 ') + cap.no, text = b.type === 'caption' ? cap.caption || f.caption : f.caption || cap.caption;   // 그림 설명 블록은 원고(번역문)의 글을 앞세움
              const imgs = files.map(fn => `<img data-file="${esc(fn)}" src="" alt="${esc(label + ' ' + text)}"/>`).join('');
              const body = files.length > 1 ? `<div class="figgrid">${imgs}</div>` : imgs;
              out.push({ tag: 'figure', html: `<figure id="fig-${esc(f.no)}" class="wide">${body}<figcaption><b>${esc(label)}</b> ${esc(text)}</figcaption></figure>`, fig: f.no });
              placedNos.add(cap.no); if (b.type === 'caption') byCite.push(f.no);
            } else push('p', `<p class="figcap-missing" id="${esc(fid)}">${esc(b.text)}</p>`);
            continue;
          }
        }
        if (split && b.type === 'label') {   // PDF 쪽 아래 각주: 기호만 있는 줄은 빼고 작은 글씨로
          const t = (b.text || '').trim(); if (/^[*†‡§¶\s]*$/.test(t)) continue;
          push('p', `<p class="fn" id="${esc(c.id)}-b${b.seq}">${esc(t)}</p>`); continue;
        }
        if (b.type === 'break') { push('p', `<p class="scene-break" id="${esc(c.id)}-b${b.seq}">· · ·</p>`); continue; }
        if (b.type === 'figure') continue;            // 원고 속 그림은 그림 대장의 이미지로 대신함
        if (b.type === 'list') { (list ||= []).push(b.text); continue; }
        flushList();
        if (/^h[1-4]$/.test(b.type)) { const h = hTag(b.type); push(h, `<${h} id="${esc(c.id)}-b${b.seq}">${headText(b)}</${h}>`); continue; }
        if (b.type === 'box' && (b.text || '').trim()) { push('aside', boxHtml(b, `${c.id}-b${b.seq}`)); continue; }
        if (b.type === 'activity' && (b.text || '').trim()) { push('div', `<div class="activity" id="${esc(c.id)}-b${b.seq}"><p>${rich(b.text)}</p></div>`); continue; }
        if (b.type === 'ref') { push('p', `<p class="note">${esc(b.text)}</p>`); continue; }
        if (b.type === 'table') { push('div', `<div class="tbl-wrap">${keepHead(tblCap(b, lang) + tableHtml(b.meta || {}))}</div>`); continue; }
        const t = b.text || ''; if (!t.trim()) continue;
        push('p', `<p${b.type === 'dialog' ? ' class="dialog"' : ''} id="${esc(c.id)}-b${b.seq}">${rich(t)}</p>`);
        // 이 문단이 처음 인용한 그림·영상을 바로 뒤에
        for (const m of t.matchAll(citeRe(lang))) {
          const f = figs.find(x => figParts(x.no).n === m[1]); if (!f || placedF.has(f.no)) continue;
          const h = figHtml(f); if (!h) continue; placedF.add(f.no); out.push(h);
        }
        for (const m of t.matchAll(videoRe)) {
          const v = vids.find(x => x.label === 'Video ' + m[1]); if (!v || placedV.has(v.code)) continue;
          placedV.add(v.code); push('aside', vidHtml(v));
        }
      }
      flushList(); flushRefs();
      // 그림 설명 블록의 자리는 원본 PDF의 쪽 배치일 뿐 → 그림을 처음 말하는 문단 바로 뒤로 옮김(본문에 없으면 그대로)
      for (const no of byCite) {
        const re = new RegExp(`(?:그림|Fig(?:ure|\\.)?s?)\\s*${no.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d-]|\\.\\d)`);
        const from = out.findIndex(o => o.fig === no), cite = out.findIndex(o => o.tag === 'p' && re.test(o.html.replace(/<[^>]+>/g, '')));
        if (cite < 0) continue;
        const [fg] = out.splice(from, 1); let at = cite - (from < cite ? 1 : 0) + 1;
        while (out[at] && out[at].fig && byCite.includes(out[at].fig) && moved.has(out[at].fig)) at++;   // 같은 문단이 여러 그림을 말하면 차례대로
        out.splice(at, 0, fg); moved.add(no);
      }
      // 인용 안 된 그림은 장 끝에(편집자 확인용)
      for (const f of figs) if (!placedF.has(f.no)) { const h = figHtml(f); if (h) { out.push(h); placedF.add(f.no); } }
      for (const v of vids) if (!placedV.has(v.code)) push('aside', vidHtml(v));
      (out.filter(o => o.fig)).forEach(o => used.add(o.fig));
      const by = c.author ? `<span class="by">${esc(c.author)}</span>` : '';
      const h1 = title === '' && split ? '' : `<h1>${esc(title)}${by}</h1>`;   // 제목 없는 장(부만 있는 PDF의 앞쪽 글)은 h1을 만들지 않음
      let header = `<header class="chap-open" id="${esc(c.id)}">${sections ? '' : `<div class="chap-no">${lang === 'en' ? 'SECTION' : '절'} ${chNo}</div>`}<h1>${esc(title)}${by}</h1></header>`;
      if (c.kind === 'part') header = `<header class="chap-open part-open" id="${esc(c.id)}">${c.chapLabel ? `<div class="chap-no">${esc(c.chapLabel)}</div>` : ''}<h1>${esc(title)}</h1></header>`;
      else if (c.chapLabel === null) header = `<header class="chap-open" id="${esc(c.id)}">${h1}</header>`;
      else if (typeof c.chapLabel === 'string') header = `<header class="chap-open" id="${esc(c.id)}" data-label="${esc(c.chapLabel)}"><div class="chap-no">${esc(c.chapLabel)}</div>${h1}</header>`;
      return { id: c.id, num: chNo, title, label: c.label || '', header, blocks: out, cite: {}, lost_chars: 0, citePrefix: `S${chNo}-F`, ...(split ? { kind: c.kind || null, chap_label: typeof c.chapLabel === 'string' ? c.chapLabel : null } : {}) };
    });
    // 앞부분 전면 그림(앞-N): 제목 없는 장으로 첫 부 앞(부가 없으면 맨 앞)에
    const frontFigs = (figures || []).map(f => ({ f, m: /^앞-(\d+)$/.exec(normNo(f.no)) })).filter(x => x.m).sort((a, b) => +a.m[1] - +b.m[1]).map(x => x.f);
    const frontBlocks = [], emptyFront = [];   // emptyFront: 파일이 없어 뺀 앞부분 그림 번호(조판 화면에 알림)
    frontFigs.forEach(f => {
      const fl = f.source_files || []; if (!fl.length) { emptyFront.push(f.no); return; }
      const n = frontBlocks.length + 1;
      frontBlocks.push({ tag: 'figure', html: `<figure class="fullpage" id="front-${n}">${fl.map(fn => `<img data-file="${esc(fn)}" src="" alt="앞부분 그림 ${n}"/>`).join('')}</figure>`, fig: null });
    });
    if (frontBlocks.length) {
      const pi = outCh.findIndex(c => c.kind === 'part');
      outCh.splice(pi < 0 ? 0 : pi, 0, { id: 'F0', num: 0, title: '', label: '', kind: 'front', header: '<header class="chap-open front-open" id="F0"></header>', blocks: frontBlocks, cite: {}, lost_chars: 0, citePrefix: 'S0-F' });
    }
    const unevenNos = chapters.flatMap(c => c.blocks || []).filter(b => b.type === 'table' && uneven(b.meta || {})).map(b => (b.meta && b.meta.no) || '번호 없음');
    const files = [...new Set(outCh.flatMap(c => c.blocks).flatMap(b => [...b.html.matchAll(/data-file="([^"]+)"/g)].map(m => m[1])))];
    return {
      format: 'ebook-layout-package/1', book_title: book.title, imprint: template.imprint, lang, layout: layout || template.layout,
      sizes: template.sizes, page_css: template.page_css,
      css: template.css + (chapters.some(c => c.kind != null || c.chapLabel !== undefined || c.title != null) ? SPLIT_CSS : '') + (frontBlocks.length ? FRONT_CSS : '') + (chapters.some(c => (c.blocks || []).some(b => b.type === 'table')) ? TABLE_CSS : '') + (outCh.some(c => c.blocks.some(b => b.html.startsWith('<ul class="blist numbered'))) ? NUM_LIST_CSS : '') + (outCh.some(c => c.blocks.some(b => b.html.includes('<sup>'))) ? SUP_CSS : '') + (outCh.some(c => c.blocks.some(b => b.tag === 'h4')) ? H4_CSS : '') + (lang === 'en' ? EN_CSS : EN_CSS.replace(/html\[lang=en\][^}]*}/g, '')), font_link: template.font_link + (lang === 'en' ? EN_FONTS : ''),
      cite: lang === 'en' ? { pattern: '(?:Figure|Fig\\.?)\\s*(\\d+(?:-\\d+)?)' } : null,
      chapters: outCh, figure_files: files, uneven_tables: unevenNos, untitled_chapters: untitled, empty_front_figures: emptyFront,
      unplaced_figures: (figures || []).filter(f => { if (foundNos.has(normNo(f.no)) || /^앞-\d+$/.test(normNo(f.no))) return false; const p = figParts(f.no); return !(p && plainChNos.has(p.ch)); }).map(f => f.no),
      built_from: 'site:structured_blocks', built_at: new Date().toISOString()
    };
  }
  const api = { build, figParts, version: '1.3' };
  export const PkgBuild = api;
