// 기존 web/pdfconvert.js(v4)를 모듈로 옮긴 것. 기존 사이트를 닫을 때까지 두 파일을 같이 고칩니다.
// PDF → 구조화 블록 변환기 (브라우저, pdf.js 글자 위치 사용)
// 해결하는 문제: 2단 읽기 순서(P-02), 줄 단위로 끊긴 문단(P-16), 캡션·그림 속 글자 조각이 본문에 섞임(P-17)
// 블록 type: heading | para | caption | label(그림 속 글자, 본문에서 제외) | list | table(2단 책만)
// 2단 책(의학서) 규칙은 이름에 two/multi가 붙은 곳에만 있고, 1단 책의 결과는 바뀌지 않는다
  const CAP = /^\s*(그림|표|Fig\.?|Figure|Table)\s*\d+([.\-]\d+)*(?![.\d]*\s*[에의을를은는이가과와로도])/i;
  const SENT_END = /([.!?。”"’)\]]|다\.|요\.|음\.|함\.)\s*$/;
  // 문장 끝 뒤에 붙은 각주 기호·인용 번호(…있었다.§ / …나은지였다.40-42)는 떼고 본다
  const sentEnd = t => SENT_END.test(t.replace(/[*†‡§¶]+\s*$/, '').replace(/([.!?。”"’)\]])[\d,\-–]+\s*$/, '$1'));
  const LIST = /^\s*([•▪■◦–]|\d+[.)]|[①-⑳])\s+/;
  const FN_MARK = /^[*†‡§¶]/;

  function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }

  async function pageItems(pdf, n) {
    const page = await pdf.getPage(n), vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const W = vp.width, H = vp.height;
    const items = tc.items.filter(it => it.str && it.str.trim()).map(it => {
      const c = it.transform[2], d = it.transform[3], e = it.transform[4], f = it.transform[5];
      const size = Math.hypot(c, d) || it.height || 10;
      return { s: it.str, x: e, y: H - f, w: it.width, size, W, H, font: it.fontName || '' };
    });
    const at = (x, y) => items.find(i => Math.abs(i.y - y) < 2 && i.x >= x - 0.5 && i.x - x < 0.6 * i.size);
    // 빈칸 글자 바로 뒤의 글자에 표시(폭이 좁아도 띄어쓰기). 2단 책에서만 씀
    for (const it of tc.items) if (it.str && !it.str.trim()) { const n = at(it.transform[4] + it.width, H - it.transform[5]); if (n) n.sp = true; }
    return { items, W, H };
  }

  // ── 2단 책 규칙 ─────────────────────────────────────────
  // 글자 수로 무게를 둔 가운뎃값·가장 많은 값(그림 속 짧은 글자에 끌려가지 않게)
  function weightedMedian(items) {
    const s = [...items].sort((p, q) => p.size - q.size), tot = s.reduce((n, i) => n + i.s.length, 0); let n = 0;
    for (const i of s) { n += i.s.length; if (n >= tot / 2) return i.size; }
    return 0;
  }
  function dominant(items, key) {
    const m = new Map(); items.forEach(i => m.set(i[key], (m.get(i[key]) || 0) + i.s.trim().length));
    return [...m].sort((p, q) => q[1] - p[1])[0]?.[0];
  }
  // 두 단에 걸친 그림 설명: 같은 줄에서 붙어 있는 조각들이 가운데 띠를 가로지르면 모두 '전체 폭'
  function spanGutter(items, g) {
    const sorted = [...items].sort((p, q) => p.y - q.y || p.x - q.x), rows = [];
    for (const it of sorted) { const row = rows.find(w => Math.abs(w[0].y - it.y) < 1.5); if (row) row.push(it); else rows.push([it]); }
    for (const row of rows) {
      row.sort((p, q) => p.x - q.x); let run = [];
      const end = () => { if (run.length > 1 && run[0].x < g && run.some(i => i.x + i.w > g + 2)) run.forEach(i => { i.col = 0; }); run = []; };
      for (const it of row) { const last = run[run.length - 1]; if (last && it.x - (last.x + last.w) > 1.2 * it.size) end(); run.push(it); }
      end();
    }
  }
  // 합자(fi·fl) 때문에 벌어진 낱말, 글꼴이 바뀌며 생긴 빈칸
  const tidy = t => t.replace(/([A-Za-z]*(?:ffi|ffl|fi|fl))\s(?=[a-z])/g, (m, w) => (/^(ffi|ffl|fi|fl)$/.test(w) || /[a-z](ffi|ffl|fi|fl)$/i.test(w) && !/^(wifi|scifi|hifi)$/i.test(w)) ? w : m)
    .replace(/([([])\s+(?=[A-Za-z\d])/g, '$1').replace(/([A-Za-z\d)])\s+([,.;:])(?=\s|$)/g, '$1$2');
  // 작은 대문자 글꼴이 'inTraCraniaL'처럼 읽힌 제목 → 'Intracranial'
  const oddWord = w => !/^[a-z][A-Z]{2,}$/.test(w) && (/^[a-z].*[A-Z]/.test(w) || (w.match(/[a-z][A-Z]/g) || []).length >= 2 || /[A-Z]{2}[a-z]+[A-Z]/.test(w) || /^(?!(?:Mc|Mac|De|Di|La|Le|Van)[A-Z])[A-Z][a-z]+[A-Z]/.test(w));
  const SMALLW = new Set(['of', 'the', 'and', 'to', 'in', 'for', 'or', 'with', 'on', 'by', 'a', 'an']);
  function fixCaps(t) {
    const words = t.match(/[A-Za-z]+/g) || [];
    if (!words.length || !(words.some(oddWord) || /^[a-z]/.test(t))) return t;
    let first = true;
    return t.replace(/[A-Za-z]+/g, w => { const l = w.toLowerCase(), keep = !first && SMALLW.has(l); first = false; return keep ? l : l[0].toUpperCase() + l.slice(1); });
  }
  const TBL = /^\s*(표|Tablev?)\s*(\d+(?:[.\-]\d+)*)\s*[.:]?\s*(.*)$/i;
  const CONT = /^\(?(Continued|계속)\)?$/i;
  const cellText = its => {
    let t = '', end = null, y = null;
    for (const it of its) {
      const sup = it.size < 7.5 && /^[\d,\-–\s]+$/.test(it.s), nl = y !== null && !sup && Math.abs(it.y - y) > 2;
      if (t && !sup && !t.endsWith(' ') && (nl || it.sp || it.x - end > 0.22 * it.size)) t += ' ';
      t += sup ? it.s.trim() : it.s; end = it.x + it.w; if (!sup) y = it.y;
    }
    return tidy(t.replace(/\s+/g, ' ').trim());
  };
  // 줄로 묶기(위첨자는 가까운 줄에)
  function rowsOf(items) {
    const rows = [];
    for (const it of [...items].sort((p, q) => p.y - q.y).filter(i => i.size >= 7.5 || !/^[\d,\-–\s]+$/.test(i.s))) {
      const row = rows.find(w => Math.abs(w.y - it.y) < 2); if (row) row.items.push(it); else rows.push({ y: it.y, items: [it] });
    }
    for (const it of items.filter(i => i.size < 7.5 && /^[\d,\-–\s]+$/.test(i.s))) {
      const row = rows.filter(w => it.y < w.y + 1 && it.y > w.y - 8).sort((p, q) => Math.abs(p.y - it.y) - Math.abs(q.y - it.y))[0]; if (row) row.items.push(it);
    }
    rows.forEach(w => w.items.sort((p, q) => p.x - q.x));
    return rows.sort((p, q) => p.y - q.y);
  }
  // 표: 'Table n.n' 아래, 본문보다 작은 글씨 칸들을 머리줄의 칸 위치로 나눠 되살림. 찾은 표의 글자는 쪽에서 뺀다
  function takeTables(p, bodySize, bodyFont) {
    const found = [], g = bodyGutter(p.items, p.W, bodySize) ?? p.W / 2;
    for (const cap of p.items.filter(i => /^\s*(표|Tablev?)(\s*\d|\s*$)/i.test(i.s) && i.font !== bodyFont)) {
      if (cap.used) continue;
      const left = cap.x < g, free = p.items.filter(i => !i.used);
      const capRow = free.filter(i => Math.abs(i.y - cap.y) < 3 && i.x >= cap.x - 1).sort((a, b) => a.x - b.x);
      const capIts = []; for (const i of capRow) { const l = capIts[capIts.length - 1]; if (l && i.x - (l.x + l.w) > 3 * i.size) break; capIts.push(i); }
      const m = cellText(capIts).match(TBL); if (!m) continue;
      const below = free.filter(i => i.y > cap.y + 3 && i.x >= cap.x - 12 && i.size < bodySize * 0.96);
      const headY = Math.min(...below.map(i => i.y)); if (!(headY - cap.y < 3 * bodySize)) continue;
      const headAll = below.filter(i => i.y - headY < 1.4 * i.size).sort((a, b) => a.x - b.x);
      const size = headAll[0].size, wide = !left || headAll.some(i => i.x > g - 2 && Math.abs(i.size - size) < 0.6 && i.font === headAll[0].font) || capIts.some(i => i.x < g && i.x + i.w > g + 2);
      const inX = i => !left || wide || i.x + i.w <= g + 2;
      const area = free.filter(i => i.y > cap.y + 3 && i.x >= cap.x - 12 && inX(i));
      const rows = rowsOf(area), take = [];
      for (const w of rows) {
        const last = take[take.length - 1];
        if (last && w.y - last.y > 3.2 * size) break;
        if (w.items.some(i => i.size > size + 0.6) || Math.abs(dominant(w.items, 'size') - size) > 0.6) break;
        take.push(w);
      }
      while (take.length > 2 && CONT.test(take[take.length - 1].items.map(i => i.s).join('').trim())) take.pop().items.forEach(i => { i.used = true; });   // 끝의 '계속' 표시
      if (take.length < 2) continue;
      const gaps = take.slice(1).map((w, k) => w.y - take[k].y), pitch = gaps.length ? Math.min(...gaps) : 0, single = pitch > 1.35 * size;
      // 첫 묶음이 머리줄(두 줄일 수 있음)
      const groups = []; take.forEach((w, k) => { if (k === 0 || single || w.y - take[k - 1].y > pitch + 1.5) groups.push([]); groups[groups.length - 1].push(w); });
      const headRows = groups.shift(), starts = [];
      let pe = -Infinity; for (const i of headRows.flatMap(w => w.items).sort((a, b) => a.x - b.x)) { if (i.x - pe > 0.9 * i.size) starts.push(i.x); pe = Math.max(pe, i.x + i.w); }
      if (starts.length < 2 || !groups.length || Math.abs(starts[0] - cap.x) > 3 * size) continue;
      const colOf = i => { let c = 0; starts.forEach((x, k) => { if (i.x >= x - 4) c = k; }); return c; };
      // 첫 칸에서 시작해 칸 경계를 지나서도 끊김 없이 이어지는 한 줄은 묶음 제목(칸으로 쪼개지 않음).
      // 다른 줄의 칸 시작 자리와 맞는 글자가 있으면 칸이 꽉 찬 보통 줄이므로 나눈다
      const cellX = ws => { const seen = new Set(), xs = []; for (const i of ws.flatMap(w => w.items).sort((p, q) => p.x - q.x)) { const c = colOf(i); if (!seen.has(c)) { seen.add(c); if (c) xs.push(i.x); } } return xs; };
      const oneRun = ws => {
        if (starts.length < 3 || ws.length !== 1 || colOf(ws[0].items[0]) !== 0) return false;
        const xs = cellX(ws), others = [headRows, ...groups].filter(o => o !== ws).flatMap(cellX);
        const c0 = ws[0].items.filter(i => colOf(i) === 0).map(i => i.s).join(''), open = c0.split('(').length > c0.split(')').length;   // 괄호가 열린 채 칸이 끝남
        if (!xs.length || (!open && xs.some(x => others.some(o => Math.abs(o - x) < 1)))) return false;
        let e = null; return ws[0].items.every(i => { const ok = e === null || i.x - e < 0.6 * i.size; e = Math.max(e ?? 0, i.x + i.w); return ok; });
      };
      const toCells = ws => oneRun(ws) ? starts.map((_, c) => (c ? '' : cellText(ws[0].items))) : starts.map((_, c) => cellText(ws.flatMap(w => w.items.filter(i => colOf(i) === c))));
      const headCells = toCells(headRows).map(fixCaps);
      const body = groups.map(toCells).map(r => (r.slice(1).every(x => !x) ? [fixCaps(r[0]), ...r.slice(1)] : r)).filter(r => r.some(Boolean));
      // 안전장치: 표로 바꾸며 글자가 빠지거나 늘면 표로 만들지 않고 원래 줄로 둔다
      const chars = t => t.replace(/[\s|]/g, '').length;
      if (chars([headCells, ...body].flat().join('')) !== chars(take.flatMap(w => w.items.map(i => i.s)).join(''))) continue;
      const all = [...capIts, ...take.flatMap(w => w.items)]; all.forEach(i => { i.used = true; });
      // 'Continued' 표시는 뺀다
      const endY = take[take.length - 1].y; p.items.filter(i => !i.used && CONT.test(i.s.trim()) && i.y > endY && i.y < endY + 30).forEach(i => { i.used = true; });
      const text = [`${/표/.test(cap.s) ? '표' : 'Table'} ${m[2]} ${m[3]}`.trim(), headCells.join(' | '), ...body.map(r => r.join(' | '))].join('\n');
      const x0 = Math.min(...all.map(i => i.x)), x1 = Math.max(...all.map(i => i.x + i.w));
      found.push({ table: { text, meta: tableMeta(text) }, text, y: cap.y, x0, x1, size, col: wide && left ? 0 : left ? 1 : 2, items: [], box: { x0, x1, y0: cap.y - size, y1: endY + 0.25 * size } });
    }
    p.items = p.items.filter(i => !i.used);
    return found;
  }

  // 단 사이 빈 띠(거터) 찾기: 쪽 가운데 40~60% 구간에서 글자가 가장 적게 지나는 x
  function findGutter(items, W) {
    const N = 100, cov = new Array(N).fill(0);
    items.forEach(it => { const a = Math.max(0, Math.floor(it.x / W * N)), b = Math.min(N - 1, Math.floor((it.x + it.w) / W * N)); for (let k = a; k <= b; k++) cov[k]++; });
    let best = null;
    for (let k = 40; k <= 60; k++) if (best === null || cov[k] < cov[best]) best = k;
    const side = Math.max(...cov.slice(15, 40)), side2 = Math.max(...cov.slice(60, 85));
    return (cov[best] <= Math.min(side, side2) * 0.15) ? (best + 0.5) / N * W : null;
  }

  // 같은 높이의 글자 조각을 한 줄로 (단을 먼저 나누고 단 안에서만 잇는다)
  // 2단 책은 본문 크기 글자만으로 단 사이를 찾는다(가운데에 걸친 그림 글자·표에 속지 않게)
  function bodyGutter(items, W, bodySize) {
    const b = items.filter(i => Math.abs(i.size - bodySize) < 0.6);
    return (b.length >= 10 ? findGutter(b, W) : null) ?? findGutter(items, W);
  }
  function toLines(items, W, multi, bodySize) {
    const g = multi ? bodyGutter(items, W, bodySize) : findGutter(items, W);
    items.forEach(it => it.col = g === null ? 0 : (it.x + it.w <= g + 2 ? 1 : it.x >= g - 2 ? 2 : 0));
    if (multi && g !== null) spanGutter(items, g);
    // 위첨자(인용 번호 등): 작은 숫자 조각은 가까운 줄에 붙인다
    // 각주 기호(*·†·‡·§·¶)도 작게 찍힌 것은 위첨자: 따로 한 줄이 되면 문단이 끊긴다
    const sup = it => (/^[\d,\-–\s]+$/.test(it.s) || /^\s*[*†‡§¶]{1,3}\s*$/.test(it.s)) && it.size < 8.5;
    const sorted = [...items].sort((p, q) => p.y - q.y || p.x - q.x);
    const lines = [];
    for (const it of sorted.filter(i => !sup(i))) {
      const ln = lines.find(l => l.col === it.col && Math.abs(l.y - it.y) < Math.max(2, 0.45 * Math.min(l.size, it.size)) && (it.col !== 0 || (it.x <= l.x1 + 3 * it.size && it.x + it.w >= l.x0 - 3 * it.size)));
      if (ln) { ln.items.push(it); ln.x0 = Math.min(ln.x0, it.x); ln.x1 = Math.max(ln.x1, it.x + it.w); ln.size = Math.max(ln.size, it.size); }
      else lines.push({ y: it.y, x0: it.x, x1: it.x + it.w, size: it.size, col: it.col, items: [it] });
    }
    for (const it of sorted.filter(sup)) {
      const ln = lines.filter(l => l.col === it.col && it.y > l.y - l.size * 1.1 && it.y < l.y + 1 && it.x >= l.x0 - it.size && it.x <= l.x1 + it.size * 1.5)
        .sort((p, q) => Math.abs(p.y - it.y) - Math.abs(q.y - it.y))[0];
      if (ln) { it.sup = true; ln.items.push(it); ln.x1 = Math.max(ln.x1, it.x + it.w); }
      else lines.push({ y: it.y, x0: it.x, x1: it.x + it.w, size: it.size, col: it.col, items: [it] });
    }
    for (const l of lines) {
      l.items.sort((p, q) => p.x - q.x);
      let t = '', prevEnd = null;
      for (const it of l.items) { if (!it.sup && prevEnd !== null && (it.x - prevEnd > 0.22 * it.size || multi && it.sp) && !t.endsWith(' ')) t += ' '; t += it.sup ? it.s.trim() : it.s; prevEnd = it.x + it.w; }
      l.text = t.replace(/\s+/g, ' ').trim();
      if (multi) { l.text = tidy(l.text); const main = l.items.filter(i => !i.sup); const its = main.length ? main : l.items, len = a => a.reduce((k, i) => k + i.s.trim().length, 0);
        // 한글은 크고 괄호 속 영문은 작은 제목: 본문 크기 이상 글자가 15%를 넘으면 그 크기를 줄의 크기로 본다
        const large = its.filter(i => i.size >= bodySize * 0.96), use = len(large) >= len(its) * 0.15 && large.length ? large : its;
        l.size = dominant(use, 'size'); l.font = dominant(use, 'font'); }
    }
    return lines.sort((p, q) => p.y - q.y);
  }

  // 2단 판정과 읽기 순서: 가운데를 가로지르는 줄(제목·넓은 캡션)은 '전체 폭', 나머지는 왼쪽/오른쪽 단
  function order(lines, W) {
    const twoCol = lines.filter(l => l.col === 1).length >= 5 && lines.filter(l => l.col === 2).length >= 5;
    if (!twoCol) { lines.forEach(l => l.col = 0); return { twoCol, lines: [...lines].sort((p, q) => p.y - q.y) }; }
    const full = lines.filter(l => l.col === 0).sort((p, q) => p.y - q.y), out = [];
    let top = -Infinity;
    const bounds = [...full.map(f => f.y), Infinity];
    bounds.forEach((b, i) => {
      const inRegion = l => l.y > top && l.y < b;
      out.push(...lines.filter(l => l.col === 1 && inRegion(l)), ...lines.filter(l => l.col === 2 && inRegion(l)));
      if (i < full.length) out.push(full[i]);
      top = b;
    });
    return { twoCol, lines: out };
  }

  function bboxOf(ls, W, H) {
    const x0 = Math.min(...ls.map(l => l.x0)), x1 = Math.max(...ls.map(l => l.x1));
    const y0 = Math.min(...ls.map(l => l.y - l.size)), y1 = Math.max(...ls.map(l => l.y + 0.25 * l.size));
    return { x: +(x0 / W).toFixed(4), y: +(y0 / H).toFixed(4), w: +((x1 - x0) / W).toFixed(4), h: +((y1 - y0) / H).toFixed(4) };
  }
  // 줄 잇기: 영어 하이픈은 붙이고, 한글이 단 끝까지 찬 줄(양끝 맞춤 중간 끊김)은 띄어쓰기 없이 잇고 확인 표시
  // 2단 책의 한글: 줄 끝은 낱말 가운데서도 끊기므로, 책의 줄 안에 나온 낱말을 세어 두고 붙일지 띄울지 정한다
  const JOSA = /^(은|는|이|가|을|를|의|에|에서|에게|으로|로|와|과|도|만|부터|까지|이며|이고|이다|인|적인|적으로|하는|하며|하고|하여|한다|된다|되는|되어|되며|된|할|한|했다|이나|으로써|으로부터)$/;
  function vocabOf(lines) {
    const word = new Map(), start = new Map(), add = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    for (const l of lines) for (const w of l.text.split(/\s+/).slice(1, -1)) if (/^[가-힣]+$/.test(w)) { add(word, w); for (let k = 1; k <= w.length; k++) add(start, w.slice(0, k)); }
    return { word: w => word.get(w) || 0, start: w => start.get(w) || 0 };
  }
  function joinKo(a, b, voc) {
    const A = a.match(/[가-힣]+$/)[0], B = b.match(/^[가-힣]+/)[0];
    if (B === '다' && /^다[.,]/.test(b)) return { t: a + b, flag: null };   // '…된' + '다.'
    const one = voc.word(A + B) * 2 + voc.start(A + B), two = Math.min(voc.word(A), voc.start(B));
    if (one || two) return { t: a + (one >= two && one ? '' : ' ') + b, flag: null };
    const glue = JOSA.test(B) ? !/[을를의는은]$/.test(A) || A.length < 2
      : A.length < 2 || !voc.word(A) && !(B.length > 1 && voc.start(B)) && !/[을를의는은에와과고며서면게로인이가어지도한된할될해던나]$/.test(A);
    return { t: a + (glue ? '' : ' ') + b, flag: '줄끝 붙임(띄어쓰기 확인)' };
  }
  function joinText(a, b, fullLine, voc) {
    if (voc) {
      if (/[가-힣]$/.test(a) && /^[가-힣]/.test(b) && fullLine) return joinKo(a, b, voc);
      if (/[가-힣]$/.test(a) && /^\([A-Za-z]/.test(b) || /[A-Za-z)]$/.test(a) && /^(은|는|가|을|를|의|에|에서|으로|로|와|과)(?![가-힣])/.test(b)) return { t: a + b, flag: null };
    }
    if (/https?:\/\/\S*$/.test(a) && /^[a-z\d]/.test(b)) return { t: a + b, flag: null };   // 줄 끝에서 끊긴 인터넷 주소
    if (/[A-Za-z]\s?-$/.test(a) && /^[a-z]/.test(b)) return { t: a.replace(/\s?-$/, '') + b, flag: 'hyphen-joined' };
    if (fullLine && /[가-힣]$/.test(a) && /^[가-힣]/.test(b)) {
      // 조사·어미로 끝난 줄은 낱말이 끝난 것으로 보고 띄운다
      if (/[을를의이가는은에도와과고며서면게로지적들께여어]$/.test(a)) return { t: a + ' ' + b, flag: null };
      return { t: a + b, flag: '줄끝 붙임(띄어쓰기 확인)' };
    }
    return { t: a + ' ' + b, flag: null };
  }

  async function convert(pdf, opts = {}) {
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) { pages.push({ n, ...(await pageItems(pdf, n)) }); opts.onProgress && opts.onProgress(n, pdf.numPages, 'read'); }
    const allItems = pages.flatMap(p => p.items);
    // 2단 책인지: 두 단인 쪽이 셋 중 하나 이상
    const weighted = weightedMedian(allItems);
    const multi = pages.filter(p => order(toLines(p.items, p.W, true, weighted), p.W).twoCol).length >= Math.max(1, pages.length * 0.33);
    const bodySize = (multi ? weighted : median(allItems.map(i => i.size))) || 10;
    const bodyFont = multi ? dominant(allItems.filter(i => Math.abs(i.size - bodySize) < 0.3), 'font') : null;
    if (multi) pages.forEach(p => { p.tables = takeTables(p, bodySize, bodyFont); });
    // 머리글·바닥글: 위아래 6% 안에서 쪽마다 반복되거나 숫자만인 줄
    const edgeKey = l => l.text.replace(/\d+/g, '#');
    const edgeCount = {};
    pages.forEach(p => { p.lines = toLines(p.items, p.W, multi, bodySize); p.lines.forEach(l => { l.edge = l.y < p.H * 0.09 || l.y > p.H * 0.92; if (l.edge) edgeCount[edgeKey(l)] = (edgeCount[edgeKey(l)] || 0) + 1; }); });
    const voc = multi ? vocabOf(pages.flatMap(p => p.lines)) : null;
    const blocks = []; let seq = 0, twoColPages = 0;
    for (const p of pages) {
      let lines = p.lines.filter(l => !(l.edge && (/^[\d\s]{1,9}$/.test(l.text) || (edgeCount[edgeKey(l)] || 0) >= 2 && pages.length > 1)));
      if (multi) {
        // 장 번호처럼 크게 찍힌 숫자는 단 사이에 끼지 않게 전체 폭으로
        lines.forEach(l => { if (l.size > bodySize * 1.8) l.col = 0; });
        lines = [...lines, ...p.tables].sort((a, b) => a.y - b.y);
      }
      const ord = order(lines, p.W); lines = ord.lines; if (ord.twoCol) twoColPages++;
      const colRight = { 0: Math.max(0, ...lines.filter(l => l.col === 0).map(l => l.x1)), 1: Math.max(0, ...lines.filter(l => l.col === 1).map(l => l.x1)), 2: Math.max(0, ...lines.filter(l => l.col === 2).map(l => l.x1)) };
      // 2단 책: 단의 왼쪽·오른쪽 끝을 본문 줄로 잰다
      const edge = c => { const b = lines.filter(l => l.col === c && !l.table && Math.abs(l.size - bodySize) < 0.6), q = (a, k) => { const s = a.sort((x, y) => x - y); return s[Math.floor((s.length - 1) * k)]; }; return b.length ? { l: q(b.map(l => l.x0), 0.2), r: q(b.map(l => l.x1), 0.9) } : null; };
      const edges = multi && ord.twoCol ? { 1: edge(1), 2: edge(2) } : {};
      // 2단 책의 소제목: 본문과 크기는 같고 글꼴이 다른 짧은 줄 + 바로 아래에 본문이나 다른 소제목이 옴
      const subHead = i => {
        const l = lines[i], prev = lines[i - 1], next = lines[i + 1], e = edges[l.col];
        if (!multi || !e || !bodyFont || l.font === bodyFont || l.items.some(it => it.font === bodyFont) || l.size < bodySize * 0.96 || l.text.length > 60 || !/^[A-Za-z가-힣\d]/.test(l.text) || /[.,;:]$/.test(l.text)) return false;
        if (l.x1 > e.r - 2 * l.size || !next || next.table || next.col !== l.col || next.y - l.y > 2.6 * l.size || next.size > bodySize * 1.15) return false;
        return !prev || prev.col !== l.col || prev.table || sentEnd(prev.text) || prev.isHead || l.y - prev.y > 1.6 * l.size;
      };
      let cur = null;
      const flush = () => { if (cur) { cur.bbox = bboxOf(cur.ls, p.W, p.H); delete cur.ls; blocks.push(cur); cur = null; } };
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i], prev = lines[i - 1];
        if (l.table) {
          flush(); const b = l.box;
          blocks.push({ seq: seq++, page: p.n, type: 'table', text: l.table.text, meta: l.table.meta, flags: ['표(칸 확인)'], size: l.size, col: l.col,
            bbox: { x: +(b.x0 / p.W).toFixed(4), y: +(b.y0 / p.H).toFixed(4), w: +((b.x1 - b.x0) / p.W).toFixed(4), h: +((b.y1 - b.y0) / p.H).toFixed(4) } });
          continue;
        }
        const isCap = CAP.test(l.text) && !(multi && l.items[0].font === bodyFont && Math.abs(l.size - bodySize) < 0.6), small = l.size < bodySize * 0.86, big = l.size > bodySize * 1.18;
        let type = isCap ? 'caption' : big ? 'heading' : (small && l.text.length < 45 && !(multi && LIST.test(l.text)) && !(cur && cur.type === 'caption')) ? 'label' : LIST.test(l.text) ? 'list' : 'para';
        // 쪽 아래 각주: 기호로 시작하는 작은 글씨 줄이 새 각주, 바로 아래 같은 크기 작은 줄은 그 각주에 이어 붙임
        const fnStart = small && FN_MARK.test(l.text);
        const fnCont = small && !fnStart && cur && cur.fn && l.col === cur.col && Math.abs(l.size - cur.size) < 0.6 && l.y > cur.lastY && l.y - cur.lastY < cur.size * 2.2;
        if (fnStart || fnCont) type = 'label';
        // 캡션 이어지는 줄: 캡션과 같은 글자 크기·같은 단이면 캡션에 붙임 (본문 조각으로 섞이지 않게)
        if (!isCap && cur && cur.type === 'caption' && Math.abs(l.size - cur.size) < 0.6 && l.col === cur.col && l.y - cur.lastY < cur.size * 2.2) type = 'caption';
        const e = edges[l.col];
        if (multi && !isCap && !fnStart && !fnCont) {
          if (subHead(i)) type = 'heading';
          l.isHead = type === 'heading';
          const near = cur && l.y > cur.lastY && l.y - cur.lastY < cur.size * 1.9 && Math.abs(l.size - cur.size) < 0.6;
          // 두 단 폭 그림 설명의 짧은 끝줄은 한쪽 단으로 잡혀도 그림 설명
          if (near && cur.type === 'caption' && cur.col === 0 && Math.abs(l.x0 - cur.x0) < 3) { type = 'caption'; l.col = 0; }
          // 목록·참고문헌: 번호보다 안으로 들어간 줄은 같은 항목
          else if (near && cur.type === 'list' && l.col === cur.col && l.x0 > cur.x0 + 2 && !LIST.test(l.text)) type = 'list';
          // 작은 글씨 문단의 짧은 끝줄(표 주석 등)
          else if (near && type === 'label' && cur.type === 'para' && l.col === cur.col && Math.abs(l.x0 - cur.x0) < 3) type = 'para';
          // 표 바로 아래 작은 글씨는 표 주석
          else if (type === 'label' && !cur && prev && prev.table && l.y - prev.box.y1 < 3 * l.size) type = 'para';
        }
        const colW = ord.twoCol && l.col ? p.W * 0.45 : p.W * 0.85;
        const cont = fnCont || cur && cur.type === type && type !== 'heading' && type !== 'label' && l.col === cur.col && l.y > cur.lastY &&
          l.y - cur.lastY < Math.max(cur.size, l.size) * 1.9 && Math.abs(l.size - cur.size) < 0.8 &&
          !(type === 'para' && l.x0 - cur.x0 > l.size * 0.8 && !sentEnd(cur.text) === false) &&
          !(type === 'list' && LIST.test(l.text)) && !isCap;
        // 앞 줄이 단 폭보다 많이 짧고 문장이 끝났으면 문단 끝
        const prevShortEnd = cur && cur.type !== 'caption' && !(multi && (cur.type === 'list' || cur.size < bodySize * 0.86)) && prev && (multi && e ? prev.x1 < e.r - 1.5 * prev.size : (prev.x1 - prev.x0) < colW * 0.8) && sentEnd(cur.text);
        if (fnCont || (cont && !prevShortEnd && !fnStart)) {
          const last = cur.ls[cur.ls.length - 1]; const j = joinText(cur.text, l.text, last.x1 >= colRight[last.col] - 0.8 * last.size, voc); cur.text = j.t; if (j.flag && !cur.flags.includes(j.flag)) cur.flags.push(j.flag);
          cur.ls.push(l); cur.lastY = l.y; if (multi) cur.x0 = cur.type === 'list' ? cur.x0 : Math.min(cur.x0, l.x0);
        } else {
          flush();
          cur = { seq: seq++, page: p.n, type, text: l.text, flags: [], ls: [l], size: l.size, col: l.col, x0: l.x0, lastY: l.y, fn: fnStart };
          if (multi && type === 'heading') { const t = fixCaps(l.text); if (t !== l.text) { cur.text = t; cur.flags.push('대소문자 확인'); } }
          if (type === 'label') cur.flags.push(fnStart ? '각주' : '그림 속 글자로 추정');
        }
      }
      flush();
      opts.onProgress && opts.onProgress(p.n, pages.length, 'layout');
    }
    // 2단 책: 왼쪽 단 끝에서 문장이 끝나지 않았으면 오른쪽 단 첫 본문과 잇는다(사이에 그림 설명·그림 글자만 있을 때)
    if (multi) for (let i = blocks.length - 1; i > 0; i--) {
      const b = blocks[i]; if (b.type !== 'para') continue;
      let k = i - 1; while (k >= 0 && blocks[k].page === b.page && /^(caption|label|table)$/.test(blocks[k].type)) k--;
      const a = blocks[k];
      if (!a || a.page !== b.page || !(a.type === 'para' || a.type === 'list') || sentEnd(a.text) || Math.abs(a.size - b.size) > 0.6) continue;
      if (!(a.col === 1 && b.col === 2) && !(a.col === b.col && k < i - 1)) continue;
      const j = joinText(a.text, b.text, !!voc, voc); a.text = j.t; if (j.flag && !a.flags.includes(j.flag)) a.flags.push(j.flag);
      a.flags.push('옆 단과 이어짐', ...b.flags.filter(f => !a.flags.includes(f))); blocks.splice(i, 1);
    }
    // 쪽을 넘어가는 문단 잇기: 앞 쪽 마지막 본문이 문장 끝이 아니고 다음 쪽 첫 본문이 이어지면 합침
    // 본문 크기 문단만(작은 글씨 각주·상자 글이 다음 쪽 첫 줄을 끌어오지 않게)
    const body = b => b.type === 'para' && b.size >= bodySize * 0.86;
    for (let i = blocks.length - 1; i > 0; i--) {
      const b = blocks[i]; if (!body(b)) continue;
      // 2단 책: 앞 쪽이 목록으로 끝났으면 문장이 끊긴 그 항목에 잇고, 끝난 항목이면 잇지 않는다
      if (multi) {
        let k = i - 1; while (k >= 0 && /^(caption|label|table)$/.test(blocks[k].type)) k--;
        const a = blocks[k];
        if (a && a.type === 'list' && a.page < b.page) {
          if (!sentEnd(a.text) && Math.abs(a.size - b.size) < 0.6) { const j = joinText(a.text, b.text, !!voc, voc); a.text = j.t; a.flags.push('다음 쪽과 이어짐'); blocks.splice(i, 1); }
          continue;
        }
      }
      const prevIdx = (() => { for (let k = i - 1; k >= 0; k--) { if (blocks[k].page < b.page && body(blocks[k])) return k; if (blocks[k].page === b.page && body(blocks[k])) return -1; } return -1; })();
      if (prevIdx < 0) continue;
      const a = blocks[prevIdx];
      // 2단 책: 그림·표만 있는 쪽은 건너서 잇는다(사이에 제목이 있으면 잇지 않음)
      const nextPage = a.page === b.page - 1 || (multi && !blocks.slice(prevIdx + 1, i).some(x => /^(heading|list)$/.test(x.type)));
      if (nextPage && !sentEnd(a.text) && !/^⎋/.test(b.text) && blocks.filter(x => x.page === b.page && body(x))[0] === b) {
        a.text = joinText(a.text, b.text, !!voc, voc).t; a.flags.push('다음 쪽과 이어짐'); blocks.splice(i, 1);
      }
    }
    blocks.forEach((b, i) => { b.seq = i; delete b.size; delete b.col; delete b.x0; delete b.lastY; delete b.fn; });
    const stats = { pages: pages.length, twoColPages, bodySize: +bodySize.toFixed(1),
      count: blocks.reduce((m, b) => (m[b.type] = (m[b.type] || 0) + 1, m), {}) };
    return { blocks, stats };
  }
// 표 블록 글 ↔ 표 내용(첫 줄 표 제목, 둘째 줄 머리줄, 그다음 줄마다 한 행, 칸은 ' | ')
export function tableMeta(text) {
  const [cap = '', head = '', ...rows] = String(text || '').split('\n'), cut = l => l.split('|').map(x => x.trim());
  const m = cap.match(/^\s*(?:표|Table)\s*(\d+(?:[.\-]\d+)*)\s*(.*)$/i);
  return { no: m ? m[1] : '', caption: m ? m[2].trim() : cap.trim(), head: head ? cut(head) : [], rows: rows.filter(r => r.trim()).map(cut) };
}
export const PdfConvert = { convert };
