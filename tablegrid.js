(function (root) {
// 표의 합친 칸(병합) 위치. next/lib/engine/tablegrid.js와 같이 고칩니다.
// 칸 모양은 표 편집기(book_tables.grid)와 같음: { t: 글, cs: 가로 칸 수, rs: 세로 줄 수, hid: 다른 칸에 가려진 자리 }
/** 칸 목록 [{ r, c, cs, rs, t }] → grid. 합친 칸도 칸 안 줄바꿈도 없거나 위치를 읽을 수 없으면 null */
function gridOf(cells) {
  if (!cells.length || cells.some(x => ![x.r, x.c, x.cs, x.rs].every(Number.isInteger) || x.r < 0 || x.c < 0 || x.cs < 1 || x.rs < 1)) return null;
  if (!cells.some(x => x.cs > 1 || x.rs > 1 || x.t.includes('\n'))) return null;
  const r0 = Math.min(...cells.map(x => x.r)), H = Math.max(...cells.map(x => x.r)) - r0 + 1, W = Math.max(...cells.map(x => x.c + x.cs));
  const g = Array.from({ length: H }, () => Array.from({ length: W }, () => ({ t: '', cs: 1, rs: 1 })));
  for (const x of cells) {
    const r = x.r - r0, rs = Math.min(x.rs, H - r);
    for (let i = r; i < r + rs; i++) for (let j = x.c; j < x.c + x.cs; j++) g[i][j] = { t: '', cs: 1, rs: 1, hid: true };
    g[r][x.c] = { t: x.t, cs: x.cs, rs };
  }
  return g;
}
/** grid → 칸 수를 맞춘 글자 줄(가려진 자리는 빈 글, 칸 안 줄바꿈은 빈칸) */
const gridRows = g => g.map(r => r.map(c => (c.hid ? '' : c.t.replace(/\s*\n\s*/g, ' '))));
/** 칸 목록과 줄 글 → 표 블록에 넣을 { head, rows, grid } */
function tableOf(cells, raw) {
  const grid = gridOf(cells), rows = grid ? gridRows(grid) : raw;
  return { head: rows[0] || [], rows: rows.slice(1), grid };
}
root.TableGrid = { gridOf, gridRows, tableOf };
})(window);
