import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskIconColor, inkOf, isBrightSpot, parseColor, mapColor, isInkColor, figureRisk, spotTint } from '../lib/ink.ts';

const ONE = { inks: 1 } as const, TWO = { inks: 2, spot: { hex: '#0f5c6e', name: 'PANTONE 3155 C' } } as const, FOUR = { inks: 4 } as const;

test('inkOf: 미지정·예전 color 값은 null', () => {
  assert.equal(inkOf(null), null);
  assert.equal(inkOf({ color: 'mono' }), null);
  assert.equal(inkOf({ color: 'color', paper_mm: 0.1 }), null);
  assert.deepEqual(inkOf({ inks: 1 }), { inks: 1 });
  assert.deepEqual(inkOf({ inks: 2, spot: { hex: '#0f5c6e', name: 'X' } }), { inks: 2, spot: { hex: '#0f5c6e', name: 'X' } });
});
test('inkOf: 2도 별색이 잘못되면 1도로 낮춤', () => {
  assert.deepEqual(inkOf({ inks: 2, spot: { hex: 'red;}', name: '' } }), { inks: 1, downgraded: true });
  assert.deepEqual(inkOf({ inks: 2 }), { inks: 1, downgraded: true });
});
test('parseColor: 여러 형태', () => {
  assert.deepEqual(parseColor('rgb(28, 34, 48)'), { r: 28, g: 34, b: 48, a: 1 });
  assert.deepEqual(parseColor('rgba(0, 0, 0, 0)'), { r: 0, g: 0, b: 0, a: 0 });
  assert.deepEqual(parseColor('rgb(0 0 0 / 50%)'), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.equal(parseColor('currentcolor'), null);
});
test('mapColor 4도·투명은 그대로(null)', () => {
  assert.equal(mapColor('rgb(15, 92, 110)', FOUR), null);
  assert.equal(mapColor('rgba(0, 0, 0, 0)', ONE), null);
});
test('mapColor 1도: 거의 검정은 #000, 나머지는 같은 밝기 회색', () => {
  assert.equal(mapColor('rgb(28, 34, 48)', ONE), 'rgb(0, 0, 0)');
  const g = parseColor(mapColor('rgb(232, 241, 243)', ONE)!)!;
  assert.ok(g.r === g.g && g.g === g.b && g.r > 220);
});
test('mapColor 1도: 반투명은 흰 바탕과 합침', () => {
  assert.equal(mapColor('rgba(0, 0, 0, 0.5)', ONE), 'rgb(128, 128, 128)');
});
test('mapColor 2도: 채도 있는 진한 색은 별색 100%', () => {
  assert.equal(mapColor('rgb(15, 92, 110)', TWO), 'rgb(15, 92, 110)');
  assert.equal(mapColor('rgb(20, 40, 100)', TWO), 'rgb(15, 92, 110)'); // 채도 있고 L≤0.35
  assert.ok(isInkColor(mapColor('rgb(181, 83, 42)', TWO)!, TWO));     // 주황(L≈0.44) → 별색의 어떤 농도
});
test('mapColor 2도: 연한 상자 바탕은 별색 옅은 농도, 회색은 회색', () => {
  const t = mapColor('rgb(232, 241, 243)', TWO)!;
  assert.ok(isInkColor(t, TWO));
  const tc = parseColor(t)!;
  assert.ok(!(tc.r === tc.g && tc.g === tc.b), '옅은 청록 상자는 회색이 아니라 별색 농도');
  const g = parseColor(mapColor('rgb(217, 221, 229)', TWO)!)!;
  assert.ok(Math.abs(g.r - g.b) <= 1);
});
test('인쇄 잉크로 쓸 수 있는 색인지 판단 (isInkColor)', () => {
  assert.equal(isInkColor('rgba(0, 0, 0, 0.5)', ONE), false);
  assert.equal(isInkColor('rgb(10, 10, 10)', ONE), true);
  assert.equal(isInkColor('rgb(10, 10, 20)', ONE), false);
  assert.equal(isInkColor(spotTint('#0f5c6e', 20), TWO), true);
});
test('spotTint: 100%는 별색, 0%에 가까울수록 흰색', () => {
  assert.equal(spotTint('#0f5c6e', 100), 'rgb(15, 92, 110)');
  assert.equal(spotTint('#000000', 50), 'rgb(128, 128, 128)');
});
test('figureRisk: 회색 그림은 안전, 빨강·파랑 섞인 그림은 의심', () => {
  const px = (cols: number[][], n = 100) => Uint8ClampedArray.from(cols.flatMap(c => Array.from({ length: n }, () => [...c, 255])).flat());
  assert.equal(figureRisk(px([[120, 120, 120]])).suspect, false);
  assert.equal(figureRisk(px([[200, 30, 30], [30, 30, 200], [240, 240, 240]])).suspect, true);
  assert.equal(figureRisk(px([[200, 30, 30], [240, 240, 240]])).suspect, false);
});
test('mapColor 2도: 채도 있어도 거의 검정(본문 글자)은 #000', () => {
  assert.equal(mapColor('rgb(28, 34, 48)', TWO), 'rgb(0, 0, 0)');
});
test('mapColor 2도: SAT_MIN 경계', () => {
  const lo = parseColor(mapColor('rgb(104, 128, 152)', TWO)!)!; // S≈0.189
  assert.ok(lo.r === lo.g && lo.g === lo.b);
  const hi = parseColor(mapColor('rgb(102, 128, 154)', TWO)!)!; // S≈0.205
  assert.ok(!(hi.r === hi.g && hi.g === hi.b));
});
test('inkOf: 3자리 hex', () => {
  assert.deepEqual(inkOf({ inks: 2, spot: { hex: '#0af', name: 'S' } }), { inks: 2, spot: { hex: '#0af', name: 'S' } });
});

test('isBrightSpot: 밝은 별색만 true', () => {
  assert.equal(isBrightSpot('#ffe600'), true);
  assert.equal(isBrightSpot('#0f5c6e'), false);
  assert.equal(isBrightSpot('red;}'), false);
});
test('mapColor 2도: 흰색 근처 중립색은 별색 농도가 아니라 회색', () => {
  const RED = { inks: 2, spot: { hex: '#b5121b', name: 'R' } } as const;
  for (const ink of [TWO, RED]) {
    for (const hex of ['#fafbfc', '#f3f7f8', '#f6fafb']) {
      const m = mapColor(hex, ink)!;
      const [r, g, b] = m.match(/\d+/g)!.map(Number);
      assert.ok(r === g && g === b, `${hex} -> ${m}`);
    }
  }
  const t = mapColor('#0f5c6e', TWO)!;
  const [r, g, b] = t.match(/\d+/g)!.map(Number);
  assert.ok(!(r === g && g === b), t);
});

test('maskIconColor: 마스크 아이콘(가는 선)은 1도에서 먹 100%, 2도·4도는 그대로(null)', () => {
  assert.equal(maskIconColor({ inks: 1 }), 'rgb(0, 0, 0)');
  assert.equal(maskIconColor({ inks: 2, spot: { hex: '#1d5f7a', name: '' } }), null);
  assert.equal(maskIconColor({ inks: 4 }), null);
});
