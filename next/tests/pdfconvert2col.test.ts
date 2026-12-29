import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../lib/engine/pdfconvert.js';

// 2단 의학서 쪽을 흉내 낸 가짜 pdf.js 문서(내용은 지어낸 것): [글자, x, y(위에서부터), 너비, 크기, 글꼴]
const { PdfConvert } = M;
const tableMeta = (M as unknown as { tableMeta: (t: string) => unknown }).tableMeta;
type It = [string, number, number, number, number, string?];
const W = 678, H = 849, L = 81, R = 345, CW = 240;
const fakePdf = (pages: It[][]) => ({
  numPages: pages.length,
  getPage: async (n: number) => ({
    getViewport: () => ({ width: W, height: H }),
    getTextContent: async () => ({ items: pages[n - 1].map(([str, x, y, w, size, f]) => ({ str, width: w, height: size, fontName: f || 'body', transform: [size, 0, 0, size, x, H - y] })) }),
  }),
});
const full = (t: string, x: number, y: number, w = CW): It => [t, x, y, w, 10];
// 단을 채우는 본문: 끝줄이 문장 끝인 문단
const fill = (x: number, y: number, n: number, tag: string): It[] =>
  Array.from({ length: n }, (_, i) => full(i === n - 1 ? `the ${tag} closes here.` : `${tag} filler words run along the full column width and`, x, y + i * 12, i === n - 1 ? 110 : CW));
const conv = async (...pages: It[][]) => (await PdfConvert.convert(fakePdf(pages))).blocks as { type: string; text: string; page: number; flags: string[]; meta?: { no: string; caption: string; head: string[]; rows: string[][] } }[];
const dump = (bs: { type: string; text: string }[]) => bs.map(b => `${b.type}: ${b.text}`).join('\n');

test('그림 번호가 더 큰 글씨여도 그림 설명은 끝줄까지 한 블록', async () => {
  const bs = await conv([
    ['Fig. 1.1', L, 200, 25, 9, 'capB'], ['Sample branches and their', 110, 200, 180, 8, 'capT'],
    ['targets in the drawing. (From a', L, 210, 200, 8, 'cap'], ['made-up atlas; 2016:1-2.)', L, 220, 90, 8, 'cap'],
    ...fill(L, 250, 8, 'left'), ...fill(R, 250, 8, 'right'),
  ]);
  const c = bs.filter(b => b.type === 'caption');
  assert.deepEqual(c.map(b => b.text), ['Fig. 1.1 Sample branches and their targets in the drawing. (From a made-up atlas; 2016:1-2.)'], dump(bs));
});

test('두 단에 걸친 그림 설명은 단으로 쪼개지지 않음', async () => {
  const bs = await conv([
    ...fill(L, 400, 8, 'left'), ...fill(R, 400, 8, 'right'),
    ['Fig. 1.3', 141, 300, 25, 9, 'capB'], ['Wide caption title that crosses the middle.', 170, 300, 206, 8, 'capT'], ['(From an invented', 378, 300, 157, 8, 'cap'],
    ['atlas of nothing, volume two.', 141, 310, 405, 8, 'cap'], ['In: Someone, ed.', 141, 320, 100, 8, 'cap'], ['Title', 243, 320, 60, 8, 'it'], ['. 2016:624.)', 303, 320, 173, 8, 'cap'],
  ]);
  const c = bs.filter(b => b.type === 'caption');
  assert.deepEqual(c.map(b => b.text), ['Fig. 1.3 Wide caption title that crosses the middle. (From an invented atlas of nothing, volume two. In: Someone, ed. Title. 2016:624.)'], dump(bs));
});

test('왼쪽 단 끝에서 끊긴 문장은 오른쪽 단 첫 줄과 이어지고, 쪽도 넘어감', async () => {
  const bs = await conv(
    [['7', 583, 120, 24, 50, 'num'], full('Sentence one starts on the left column and is still', L, 700), full('going when the column ends at the', L, 712),
      ...fill(L, 400, 8, 'left'), full('second column, where it stops.', R, 232, 140), full('Another one begins and runs on', R, 700), full('until the page ends with the', R, 712), ...fill(R, 400, 8, 'right')],
    [['Label word', 90, 100, 40, 8, 'lab'], ['Other label', 400, 120, 40, 8, 'lab'], full('next page, where it stops.', L, 300, 130), ...fill(L, 400, 8, 'left'), ...fill(R, 400, 8, 'right')],
  );
  assert.ok(bs.some(b => /column ends at the second column, where it stops\.$/.test(b.text)), dump(bs));
  assert.ok(bs.some(b => /page ends with the next page, where it stops\.$/.test(b.text)), dump(bs));
});

test('단을 꽉 채운 줄이 마침표로 끝나도 같은 문단이면 나누지 않고, 들여 쓴 줄은 새 문단', async () => {
  const bs = await conv([
    full('First paragraph line fills the whole column and ends.', L, 300), full('Same paragraph goes on without any indent and stops.', L, 312),
    full('Second paragraph is indented and also fills its line.', L + 12, 324, 228), full('It goes on for one more line that is full.', L, 336),
    full('Third paragraph is indented again and ends.', L + 12, 348, 228), ...fill(L, 400, 8, 'left'), ...fill(R, 400, 8, 'right'),
  ]);
  const t = bs.filter(b => b.type === 'para').map(b => b.text);
  assert.ok(t.includes('First paragraph line fills the whole column and ends. Same paragraph goes on without any indent and stops.'), dump(bs));
  assert.ok(t.includes('Second paragraph is indented and also fills its line. It goes on for one more line that is full.'), dump(bs));
});

test('본문과 같은 크기의 굵은 소제목은 제목이 되고, 작은 대문자 표기는 바로잡음. 저자 이름·기울임 줄은 제목이 아님', async () => {
  const bs = await conv([
    ['Ann B. Writer, Carl D. Author', L, 175, 124, 10, 'name'], ['introDuction', L, 238, 71, 12, 'h'],
    ...fill(L, 256, 4, 'intro'), ['inTraCraniaL', L, 330, 75, 10, 'sub'], ['Meatal', L, 345, 32, 10, 'sub'], ...fill(L, 357, 4, 'one'),
    full('A sentence with a long italic term, namely the', L, 420), ['nervus exemplaris', L, 432, 80, 10, 'it'], full('which goes on.', L, 444, 60),
    ['Lip DEprEssors', L, 470, 80, 10, 'sub'], ...fill(L, 482, 4, 'two'), ['ConClusion', L, 550, 60, 10, 'sub'], ...fill(L, 562, 4, 'three'), ...fill(R, 256, 12, 'right'),
  ]);
  assert.deepEqual(bs.filter(b => b.type === 'heading').map(b => b.text), ['Introduction', 'Intracranial', 'Meatal', 'Lip Depressors', 'Conclusion'], dump(bs));
  assert.ok(bs.some(b => b.text === 'A sentence with a long italic term, namely the nervus exemplaris which goes on.'), dump(bs));
});

test('참고문헌·목록은 한 건이 한 블록(짧은 끝줄까지)', async () => {
  const ref = (t: string, x: number, y: number, w: number): It => [t, x, y, w, 8.5];
  const bs = await conv([
    ...fill(L, 300, 10, 'left'), ...fill(R, 200, 6, 'right'), ['reFerences', R, 300, 60, 12, 'h'],
    ref('1. Writer A, Author B. A made-up title that keeps', R + 5, 315, 235), ref('going. J Invented. 4th ed.', R + 15, 325, 120), ref('2007;28(3):400–404.', R + 15, 335, 70),
    ref('2. Other C. Second title.', R + 5, 345, 100),
  ]);
  assert.deepEqual(bs.filter(b => b.type === 'list').map(b => b.text), ['1. Writer A, Author B. A made-up title that keeps going. J Invented. 4th ed. 2007;28(3):400–404.', '2. Other C. Second title.'], dump(bs));
});

test('그림 속 글자가 많은 쪽에서도 본문 크기를 제대로 잡아 그림 글자를 본문에서 뺌', async () => {
  const labs: It[] = Array.from({ length: 60 }, (_, i) => ['Nerve part', 90 + (i % 5) * 90, 90 + Math.floor(i / 5) * 14, 40, 8.2, 'lab']);
  const bs = await conv([...labs, ...fill(L, 400, 10, 'left'), ...fill(R, 400, 10, 'right')]);
  assert.ok(!bs.some(b => b.type === 'para' && /Nerve part/.test(b.text)), dump(bs));
});

const c9 = (t: string, x: number, y: number, w: number, f = 'cell'): It => [t, x, y, w, 9, f];
test('두 단에 걸친 표는 칸을 살려 표 블록 하나로, 표 주석은 따로', async () => {
  const bs = await conv([
    ['Table 1.1', 98, 93, 40, 10, 'capB'], ['Sample Parts.', 150, 93, 65, 11, 'capB'],
    c9('Part', 100, 107, 30, 'h'), c9('Action', 204, 107, 27, 'h'), c9('origin/insertion', 340, 107, 60, 'h'), c9('size', 474, 107, 36, 'h'),
    c9('Alpha', 100, 134, 32), c9('Raises the', 204, 134, 60), c9('sample', 213, 145, 30), c9('O: here', 340, 134, 40), c9('Width: 60 mm', 474, 134, 60), ['19', 535, 131, 7, 6.3, 'cell'],
    c9('Beta', 100, 159, 32), c9('Lowers it', 204, 159, 60), c9('O: there', 340, 159, 40),
    ['O, Origin; made-up note.', 100, 175, 120, 7, 'cell'],
    ...fill(L, 400, 10, 'left'), ...fill(R, 400, 10, 'right'),
  ]);
  const t = bs.filter(b => b.type === 'table');
  assert.equal(t.length, 1, dump(bs));
  assert.deepEqual(t[0].meta, { no: '1.1', caption: 'Sample Parts.', head: ['Part', 'Action', 'Origin/Insertion', 'Size'], rows: [['Alpha', 'Raises the sample', 'O: here', 'Width: 60 mm19'], ['Beta', 'Lowers it', 'O: there', '']] });
  assert.deepEqual(tableMeta(t[0].text), t[0].meta);
  assert.ok(bs.some(b => b.type === 'para' && b.text === 'O, Origin; made-up note.'), dump(bs));
});

test('한 단 안의 표는 옆 단 본문을 끌어오지 않음', async () => {
  const bs = await conv([
    ['Table 1.2', L, 93, 40, 10, 'capB'], ['One Column.', 130, 93, 65, 11, 'capB'], c9('Part', 90, 107, 30, 'h'), c9('Ratio', 206, 107, 60, 'h'),
    c9('Alpha', 90, 121, 40), c9('15/85', 206, 121, 25), c9('Beta', 90, 135, 40), c9('28/72', 206, 135, 25),
    ...fill(R, 93, 12, 'right'), ...fill(L, 300, 10, 'left'),
  ]);
  assert.deepEqual(bs.find(b => b.type === 'table')?.meta?.rows, [['Alpha', '15/85'], ['Beta', '28/72']], dump(bs));
  assert.ok(bs.some(b => b.type === 'para' && /^right filler/.test(b.text) && /the right closes here\.$/.test(b.text)), dump(bs));
});

test('합자 때문에 벌어진 낱말(fi bers)을 붙임', async () => {
  const bs = await conv([full('The fi rst motor fi bers are signifi cant ( Fig. 1.1).', L, 300), ...fill(L, 400, 10, 'left'), ...fill(R, 400, 10, 'right')]);
  assert.ok(bs.some(b => b.text === 'The first motor fibers are significant (Fig. 1.1).'), dump(bs));
});

test('그림 글자가 가운데에 걸쳐도 그 아래 본문은 두 단으로 읽고, 표만 있는 쪽을 건너 문장을 이음', async () => {
  const mid: It[] = Array.from({ length: 6 }, (_, i) => ['Long centred label', 300, 90 + i * 14, 80, 8, 'lab']);
  const bs = await conv(
    [...fill(L, 300, 10, 'left'), ...fill(R, 300, 10, 'right'), full('The sentence is cut at the', R, 500)],
    [['Table 1.1', 98, 93, 40, 10, 'capB'], ['Parts.', 150, 93, 65, 11, 'capB'], c9('Part', 100, 107, 30, 'h'), c9('Action', 400, 107, 27, 'h'), c9('Alpha', 100, 121, 32), c9('Raises', 400, 121, 60), c9('Beta', 100, 135, 32), c9('Lowers', 400, 135, 60)],
    [...mid, full('page after the table.', L, 300, 100), ...fill(L, 330, 10, 'left'), ...fill(R, 330, 10, 'right')],
  );
  assert.ok(bs.some(b => /cut at the page after the table\.$/.test(b.text)), dump(bs));
  assert.ok(!bs.some(b => /left filler.*right filler/.test(b.text)), dump(bs));
});

test('목록 문장이 다음 쪽으로 넘어가면 그 항목에 잇고, 앞의 다른 문단에 붙이지 않음', async () => {
  const bs = await conv(
    [...fill(L, 300, 10, 'left'), full('A paragraph that leads to a list with no stop', L, 430, 200), ...fill(R, 300, 10, 'right'), ['• The last item is cut at', R, 500, 235, 10]],
    [full('the page end.', L + 10, 100, 60), ...fill(L, 130, 10, 'left'), ...fill(R, 100, 10, 'right')],
  );
  assert.ok(bs.some(b => b.type === 'list' && b.text === '• The last item is cut at the page end.'), dump(bs));
});

test('한글은 크고 괄호 속 영문은 작은 제목도 제목(그림 속 글자로 빠지지 않음)', async () => {
  const bs = await conv([
    ...fill(L, 200, 10, 'left'), ['가상해부학', L, 350, 54, 12, 'h'], ['(Imaginary Anatomy)', 137, 350, 90, 8, 'hl'], ...fill(L, 368, 10, 'more'), ...fill(R, 200, 20, 'right'),
  ]);
  assert.deepEqual(bs.filter(b => b.type === 'heading').map(b => b.text), ['가상해부학 (Imaginary Anatomy)'], dump(bs));
});

test('머리줄이 두 줄인 표도 글자를 잃지 않음', async () => {
  const bs = await conv([
    ['Table 2.1', 98, 93, 40, 10, 'capB'], ['Parts.', 150, 93, 65, 11, 'capB'], c9('Size', 474, 107, 30, 'h'), c9('Part', 100, 118, 30, 'h'), c9('Action', 204, 118, 27, 'h'), c9('(mm)', 474, 118, 27, 'h'),
    c9('Alpha', 100, 134, 32), c9('Raises', 204, 134, 60), c9('10', 474, 134, 12), c9('Beta', 100, 150, 32), c9('Lowers', 204, 150, 60), c9('20', 474, 150, 12), c9('or', 204, 161, 12),
    ...fill(L, 400, 10, 'left'), ...fill(R, 400, 10, 'right'),
  ]);
  const t = bs.find(b => b.type === 'table');
  assert.deepEqual([t?.meta?.head, ...(t?.meta?.rows || [])], [['Part', 'Action', 'Size (mm)'], ['Alpha', 'Raises', '10'], ['Beta', 'Lowers or', '20']], dump(bs));
});

test('한글: PDF에 든 좁은 빈칸을 살리고, 줄 끝에서 나뉜 낱말은 책 속 낱말을 보고 잇는다', async () => {
  const k = (i: number): It => full('가상의 문장이 단의 폭을 끝까지 채우며 이어지는 줄이고', L, 200 + i * 12);
  const bs = await conv([
    ['대표적인 보기를 들어 설명하는 가상의 글이며 여러', L, 100, CW, 10], ['낱말이 이어진다. 이러한', L, 112, 120, 10], [' ', 201, 112, 0, 10], ['보기는 줄 끝에서 대표적', 202.5, 112, 118.5, 10],
    ['인 낱말이 나뉜다. 가상신경', L, 124, CW, 10], ['(made nerve)', L, 136, 60, 10], ['는 끝난다.', 141, 136, 50, 10],
    ...Array.from({ length: 8 }, (_, i) => k(i)), full('끝난다.', L, 296, 50), ...fill(R, 100, 16, 'right'),
  ]);
  const t = bs.map(b => b.text).join('\n');
  for (const w of ['글이며 여러 낱말이', '이러한 보기는', '끝에서 대표적인 낱말이', '가상신경(made nerve)는']) assert.ok(t.includes(w), w + '\n' + dump(bs));
});

test("표: 끝의 '계속' 표시는 빼고, 칸 경계를 넘는 묶음 제목은 한 칸에", async () => {
  const bs = await conv([
    ['표 1.1', 98, 93, 40, 10, 'capB'], ['가상 표', 150, 93, 65, 11, 'capB'], c9('부분', 100, 107, 30, 'h'), c9('작용', 204, 107, 27, 'h'), c9('크기', 474, 107, 36, 'h'),
    c9('가상 묶음(Made-up Group of the', 100, 134, 103), c9('Things)', 205.5, 134, 30),
    c9('다른 묶음(Other Group of', 100, 159, 102), c9('Things)', 204.3, 159, 30),
    c9('갑', 100, 184, 100), c9('올림', 204, 184, 60), c9('을', 100, 209, 32), c9('내림', 204, 209, 60), c9('20', 474, 209, 12), c9('계속', 500, 234, 18),
    ...fill(L, 400, 10, 'left'), ...fill(R, 400, 10, 'right'),
  ]);
  const t = bs.find(b => b.type === 'table');
  assert.deepEqual(t?.meta?.rows, [['가상 묶음(Made-up Group of the Things)', '', ''], ['다른 묶음(Other Group of Things)', '', ''], ['갑', '올림', ''], ['을', '내림', '20']], dump(bs));
  assert.ok(!bs.some(b => /계속/.test(b.text)), dump(bs));
});
