import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spreads, spreadOf, clampPage, fitSize, pagePath, estimateMb, linkState, visibleProofs, newToken, sha256Hex, shareUrl } from '../lib/proof.ts';

test('spreads: 첫 쪽 혼자, 이후 2쪽씩', () => {
  assert.deepEqual(spreads(5, 'spread'), [[1], [2, 3], [4, 5]]);
  assert.deepEqual(spreads(4, 'spread'), [[1], [2, 3], [4]]);
  assert.deepEqual(spreads(1, 'spread'), [[1]]);
  assert.deepEqual(spreads(0, 'spread'), []);
  assert.deepEqual(spreads(3, 'single'), [[1], [2], [3]]);
});
test('쪽이 속한 펼침면 찾기와 쪽 번호 범위 맞추기 (spreadOf·clampPage)', () => {
  assert.equal(spreadOf(1, 5, 'spread'), 0);
  assert.equal(spreadOf(3, 5, 'spread'), 1);
  assert.equal(spreadOf(4, 4, 'spread'), 2);
  assert.equal(spreadOf(99, 5, 'spread'), 2);
  assert.equal(spreadOf(3, 5, 'single'), 2);
  assert.equal(clampPage('0', 10), 1);
  assert.equal(clampPage(11, 10), 10);
  assert.equal(clampPage('abc', 10), 1);
  assert.equal(clampPage('4.7', 10), 4);
  assert.equal(clampPage(3, 0), 1);
});
test('이미지 크기 맞추기·쪽 파일 경로·용량 어림 (fitSize·pagePath·estimateMb)', () => {
  assert.deepEqual(fitSize(3200, 4736, 1600), { w: 1081, h: 1600 });
  assert.deepEqual(fitSize(4000, 2000, 1600), { w: 1600, h: 800 });
  assert.deepEqual(fitSize(800, 1000, 1600), { w: 800, h: 1000 });
  assert.equal(pagePath('b1', 7, 3), 'b1/7/p003.jpg');
  assert.equal(pagePath('b1', 7, 1234), 'b1/7/p1234.jpg');
  assert.equal(estimateMb(110), 30.8);
});
test('공유 링크 상태: 쓸 수 있음·기한 지남·거둠 (linkState)', () => {
  const now = new Date('2026-12-17T00:00:00Z');
  assert.equal(linkState({ expires_at: '2026-12-18T00:00:00Z', revoked_at: null }, now), '쓸 수 있음');
  assert.equal(linkState({ expires_at: '2026-12-17T00:00:00Z', revoked_at: null }, now), '기한 지남');
  assert.equal(linkState({ expires_at: '2026-12-30T00:00:00Z', revoked_at: '2026-12-16T00:00:00Z' }, now), '거둠');
});
test('완료된 교정본과 내가 만드는 중인 것만 보인다 (visibleProofs)', () => {
  const rows = [
    { id: 1, status: '완료' as const, created_by: 'u2' },
    { id: 2, status: '만드는 중' as const, created_by: 'u1' },
    { id: 3, status: '만드는 중' as const, created_by: 'u2' },
  ];
  const v = visibleProofs(rows, 'u1');
  assert.deepEqual(v.done.map((r) => r.id), [1]);
  assert.deepEqual(v.mine.map((r) => r.id), [2]);
});
test('공유 토큰 만들기·해시·공유 주소 (newToken·sha256Hex·shareUrl)', async () => {
  const t = newToken();
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(t, newToken());
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(shareUrl('https://x.app', 'TOK'), 'https://x.app/proof/view?t=TOK');
  assert.equal(shareUrl('https://x.app', 'TOK', 24), 'https://x.app/proof/view?t=TOK&p=24');
  assert.equal(shareUrl('https://x.app', 'TOK', 1), 'https://x.app/proof/view?t=TOK');
});
