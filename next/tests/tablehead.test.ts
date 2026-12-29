import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { REPEAT_HEAD_SCRIPT, repeatHead } from '../lib/tablehead.ts';
import { buildOutputHtml, decorate, themePkg } from '../lib/output.ts';

const page = (body: string) => `<!doctype html><html><head><style>a{}</style></head><body>${body}</body></html>`;
const T = '<table><thead><tr><th>갑</th></tr></thead></table>';

test('머리줄 있는 표가 있을 때만 되풀이 스크립트를 넣음', () => {
  assert.equal(decorate(page('<p>글</p>'), { theme: 'medical' }), page('<p>글</p>'));
  for (const theme of ['medical', 'essay', 'health']) {
    const h = decorate(page(T), { theme });
    assert.equal(h.split(REPEAT_HEAD_SCRIPT).length, 2, theme);
    assert.ok(h.indexOf(REPEAT_HEAD_SCRIPT) < h.indexOf('</head>'), theme);
  }
});
test('자동 계산용 패키지도 같은 조건', () => {
  const pkg = (html: string) => ({ css: '', font_link: 'F', chapters: [{ blocks: [{ html }] }] });
  for (const theme of ['medical', 'essay', 'health']) {
    assert.ok(themePkg(pkg(T), theme).font_link.includes(REPEAT_HEAD_SCRIPT), theme);
    assert.ok(!themePkg(pkg('<p></p>'), theme).font_link.includes('<script>'), theme);
  }
  const p = pkg('<p></p>'); assert.equal(themePkg(p, 'medical'), p);
});

test('이어진 표에만, 한 번만 머리줄을 넣고 앞쪽 칸 너비를 따름', () => {
  const cell = () => ({ style: {} as Record<string, string> });
  const cells = [cell(), cell()], copy = { querySelectorAll: () => cells };
  const src = { querySelector: (q: string) => (q === '[data-ref="r1"]' ? { querySelector: () => ({ cloneNode: () => copy }) } : null) };
  const kids: unknown[] = [], prev = { querySelectorAll: () => [{ offsetWidth: 70 }, { offsetWidth: 30 }] };
  const t: object = { dataset: { splitFrom: 'r1', ref: 'r1' }, ownerDocument: { querySelectorAll: () => [prev, t] },
    querySelector: () => kids[0] ?? null, insertBefore: (n: unknown) => kids.unshift(n) };
  const wrapper = { querySelectorAll: (q: string) => (q === 'table[data-split-from]' ? [t] : []) };
  repeatHead(wrapper as never, src as never); repeatHead(wrapper as never, src as never);
  assert.deepEqual(kids, [copy]);
  assert.deepEqual(cells.map(c => c.style.width), ['70px', '30px']);
});
test('Paged.js가 올라오면 처리기를 등록하고 window.Paged도 그대로 쓸 수 있음', () => {
  type H = new (c: unknown) => { layout: unknown };
  const got: H[] = [], win: Record<string, unknown> = {}; win.window = win;
  runInNewContext(REPEAT_HEAD_SCRIPT.replace(/<\/?script>/g, ''), win);
  const P = { Handler: class { chunker: unknown; constructor(c: unknown) { this.chunker = c; } }, registerHandlers: (h: H) => got.push(h) };
  runInNewContext('window.Paged = P', Object.assign(win, { P }));
  assert.equal(win.Paged, P); assert.equal(got.length, 1);
  assert.equal(typeof new got[0]({ source: null }).layout, 'function');
});
test('인쇄용·전자책 문서에도 스크립트가 머리에 한 번 그대로 남음', () => {
  const body = decorate(`<!doctype html><html><head><style>a{}</style></head><body><main class="book "><section class="cover"></section>${T}</main></body></html>`, { theme: 'medical' });
  for (const mode of ['print', 'ebook'] as const) {
    const h = buildOutputHtml(body, { mode, book: { title: '가상' }, headings: [], sizeMm: { w: 188, h: 257 }, bleedMm: 3, padBlank: 0 } as never);
    assert.equal(h.split(REPEAT_HEAD_SCRIPT).length, 2, mode); assert.ok(h.indexOf(REPEAT_HEAD_SCRIPT) < h.indexOf('</head>'), mode);
  }
});
