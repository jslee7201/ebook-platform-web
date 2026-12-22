// P-07 권리 게이트 + P-05 그림 대장 연동: 산출물 7종의 계약·동의·배포 상태, 권리 없으면 잠금, 미확인 그림이 있으면 배포 막힘
import { test, expect } from '@playwright/test';
import { SupabaseMock } from './support/supabase-mock';
import { ADMIN, MEMBER, BOOKS, BOOK_B, RIGHTS, FIGURE_BLOCKERS } from './support/data';

const rpc = { figure_blockers: (a: { p_product: string }) => FIGURE_BLOCKERS[a.p_product] || [] };
const row = (page: import('@playwright/test').Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });

test('산출물별 게이트: 권리 없음=잠금, 동의 받음=배포 가능, 미확인 그림=막힘', async ({ page, context }) => {
  await SupabaseMock.install(context, { user: MEMBER, tables: { books: BOOKS, book_rights: RIGHTS, rights_log: [] }, rpc });
  await page.goto('/rights');
  await page.getByRole('tab', { name: new RegExp(BOOK_B.title) }).click();
  await expect(row(page, '종이책')).toContainText('배포 가능');
  await expect(row(page, '챗봇').locator('.pill.bad', { hasText: '잠금' })).toBeVisible();
  await expect(row(page, '오디오북').getByText('원출판사 거절')).toBeVisible();
  await expect(row(page, 'AI 번역')).toContainText('배포 가능');            // 계약엔 없지만 추가 동의 받음 (요약의 배포 가능 = 종이책·전자책·AI 번역, 웹뷰어는 그림 때문에 빠짐)
  await expect(row(page, '웹뷰어').getByText('그림 1개 미확인')).toBeVisible();
  await expect(row(page, '웹뷰어').getByRole('link', { name: '3.1' })).toHaveAttribute('href', /\/figures$/);
  const sum = page.getByRole('region', { name: '요약' });
  await expect(sum.getByText('배포 가능 3 / 7')).toBeVisible();
  await expect(sum.getByText('동의 필요: 챗봇(원출판사), 영상(저자)')).toBeVisible();
  // 일반 구성원은 배포 상태를 바꿀 수 없음
  await expect(page.getByRole('combobox', { name: /배포 상태/ })).toHaveCount(0);
});

test('관리자: 권리 없는 산출물은 배포·준비를 고를 수 없고, DB가 거부하면 알리고 되돌린다', async ({ page, context }) => {
  const mock = await SupabaseMock.install(context, {
    user: ADMIN, tables: { books: BOOKS, book_rights: RIGHTS, rights_log: [] }, rpc,
    // DB 트리거 흉내: 미확인 그림이 있는 웹뷰어를 배포로 바꾸면 거부
    onWrite: w => (w.table === 'book_rights' && w.body?.publish_status === '배포' && w.filters.some(([c, v]) => c === 'id' && v === 'eq.13'))
      ? { status: 400, body: { code: 'P0001', message: '확인 안 된 그림(3.1)이 있어 배포할 수 없습니다', details: null, hint: null } } : undefined,
  });
  await page.goto('/rights');
  await page.getByRole('tab', { name: new RegExp(BOOK_B.title) }).click();
  const chat = page.getByRole('combobox', { name: '챗봇 배포 상태' });
  await expect(chat.locator('option', { hasText: '배포' })).toBeDisabled();
  await expect(chat.locator('option', { hasText: '준비' })).toBeDisabled();

  await page.getByRole('combobox', { name: '웹뷰어 배포 상태' }).selectOption('배포');
  await expect(page.getByText('확인 안 된 그림(3.1)이 있어 배포할 수 없습니다')).toBeVisible();
  await expect(page.getByRole('combobox', { name: '웹뷰어 배포 상태' })).toHaveValue('준비');   // 다시 불러와 원래대로

  await page.getByRole('combobox', { name: '전자책(EPUB) 배포 상태' }).selectOption('배포');
  await expect(page.getByText('배포 상태를 바꿨습니다.')).toBeVisible();
  expect(mock.writes.filter(w => w.table === 'book_rights').map(w => w.body)).toEqual([{ publish_status: '배포' }, { publish_status: '배포' }]);
});

test('동의 기록: 받은 동의를 근거와 함께 RPC로 기록한다', async ({ page, context }) => {
  const mock = await SupabaseMock.install(context, { user: ADMIN, tables: { books: BOOKS, book_rights: RIGHTS, rights_log: [] }, rpc });
  await page.goto('/rights');
  await page.getByRole('tab', { name: new RegExp(BOOK_B.title) }).click();
  await row(page, '챗봇').getByRole('button', { name: '동의 기록' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('heading', { name: '챗봇 추가 동의' })).toBeVisible();
  await dlg.getByLabel('결정').selectOption('동의');
  await dlg.getByLabel('근거·메모').fill('원출판사 이메일 동의(12-01)');
  await dlg.getByRole('button', { name: '기록' }).click();
  await expect.poll(() => mock.rpcCalls.find(c => c.fn === 'record_consent')?.args).toEqual({ p_book: BOOK_B.id, p_product: 'chatbot', p_decision: '동의', p_note: '원출판사 이메일 동의(12-01)' });
});

test('실시간: 다른 사람이 동의를 철회하면 그 산출물이 바로 잠금으로 바뀐다', async ({ page, context }) => {
  const mock = await SupabaseMock.install(context, { user: MEMBER, tables: { books: BOOKS, book_rights: RIGHTS, rights_log: [] }, rpc });
  await page.goto('/rights');
  await page.getByRole('tab', { name: new RegExp(BOOK_B.title) }).click();
  await expect(page.getByText('실시간 연결됨')).toBeVisible();
  await expect(row(page, 'AI 번역')).toContainText('배포 가능');
  mock.pushChange('book_rights', 'UPDATE', { ...RIGHTS[4], consent_status: '거절', publish_status: '잠금' });
  await expect(row(page, 'AI 번역').locator('.pill.bad', { hasText: '잠금' })).toBeVisible();
});
