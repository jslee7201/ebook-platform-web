// P-11·P-12·P-13 공용 용어집: 일관성 경고, 원고 용어 검사, 저장 전 충돌 경고, 동시 수정 방지, 실시간 공유
import { test, expect } from '@playwright/test';
import { SupabaseMock } from './support/supabase-mock';
import { MEMBER, GLOSSARY } from './support/data';

let mock: SupabaseMock;
test.beforeEach(async ({ context }) => {
  mock = await SupabaseMock.install(context, { user: MEMBER, tables: { glossary_terms: GLOSSARY, glossary_history: [] } });
});

test('일관성 경고: 용어 불일치·동음이의어 의심·옛 용어 충돌', async ({ page }) => {
  await page.goto('/glossary');
  const warn = page.getByRole('region', { name: /일관성 경고/ });
  await expect(warn.getByText('용어 불일치: facial nerve → 안면신경 / 얼굴신경')).toBeVisible();
  await expect(warn.getByText('동음이의어 의심: 인두 → pharynx / larynx')).toBeVisible();
  await expect(warn.getByText(/옛 용어 충돌: '얼굴신경'은\(는\) 안면신경의 옛 용어/)).toBeVisible();
  // 사용 금지 용어는 불일치 계산에서 빠짐(stylomastoid foramen 불일치 경고 없음)
  await expect(warn.getByText(/stylomastoid/)).toHaveCount(0);
  // 경고를 누르면 목록이 그 용어로 좁혀짐
  await warn.getByText('동음이의어 의심: 인두 → pharynx / larynx').click();
  await expect(page.getByLabel('찾기')).toHaveValue('인두');
  await expect(page.getByRole('region', { name: /용어 목록/ }).locator('tbody tr')).toHaveCount(2);
});

test('원고 용어 검사: 옛 용어와 사용 금지 용어를 찾아 표준 용어를 알려 준다', async ({ page }) => {
  await page.goto('/glossary');
  await page.getByLabel('검사할 문장').fill('공동운동은 경유돌공을 지나는 신경의 손상 뒤에 생긴다.');
  await page.getByRole('button', { name: '검사', exact: true }).click();
  await expect(page.getByText('2곳을 고쳐야 합니다.')).toBeVisible();
  const out = page.locator('.out');
  await expect(out.locator('mark', { hasText: '공동운동' })).toBeVisible();
  await expect(out.locator('mark', { hasText: '경유돌공' })).toBeVisible();
  await expect(out.getByText('→연합운동')).toBeVisible();                       // 옛 용어 → 표준 용어
  await expect(out.locator('mark[title="사용 금지"]')).toHaveText('경유돌공');   // 사용 금지 용어
});

test('용어 추가: 같은 영문에 다른 한글이면 한 번 경고하고, 다시 누르면 저장', async ({ page }) => {
  await page.goto('/glossary');
  await page.getByRole('button', { name: '용어 추가' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('한글(표준)').fill('연합 운동');
  await dlg.getByLabel('영문').fill('Synkinesis');
  await dlg.getByRole('button', { name: '저장' }).click();
  await expect(dlg.getByText("'Synkinesis'은(는) 이미 '연합운동'(으)로 등록되어 있습니다.", { exact: false })).toBeVisible();
  expect(mock.writes.filter(w => w.table === 'glossary_terms')).toHaveLength(0);
  await dlg.getByRole('button', { name: '저장' }).click();
  await expect(dlg).toBeHidden();
  const w = mock.writes.find(x => x.table === 'glossary_terms' && x.method === 'POST');
  expect(w?.body).toMatchObject({ ko: '연합 운동', en: 'Synkinesis', status: '검토' });
});

test('동시 수정 방지: 다른 사람이 먼저 고친 용어(버전 다름)는 저장하지 않고 알린다', async ({ page }) => {
  await page.goto('/glossary');
  await page.getByLabel('찾기').fill('연합운동');
  await page.getByRole('row', { name: /연합운동/ }).getByRole('button', { name: '수정' }).click();
  mock.tables.glossary_terms.find(t => t.id === 3)!.version = 2;   // 그 사이 다른 사람이 저장
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('메모').fill('내 수정');
  await dlg.getByRole('button', { name: '저장' }).click();
  await expect(dlg.getByText('다른 사람이 먼저 이 용어를 고쳤습니다.', { exact: false })).toBeVisible();
  const w = mock.writes.find(x => x.method === 'PATCH');
  expect(w?.filters).toEqual(expect.arrayContaining([['id', 'eq.3'], ['version', 'eq.1']]));
});

test('실시간 공유: 다른 사람이 바꾼 용어가 새로 고침 없이 반영된다', async ({ page }) => {
  await page.goto('/glossary');
  await expect(page.getByText('실시간 연결됨', { exact: false })).toBeVisible();
  mock.pushChange('glossary_terms', 'UPDATE', { ...GLOSSARY[5], note: '목구멍 쪽', version: 2 });
  await expect(page.getByRole('row', { name: /목구멍 쪽/ })).toBeVisible();
});
