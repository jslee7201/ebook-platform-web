// 챗봇 거절 관리: 책 색인으로 시험 대화(사유별 판정·안내 문구·근거), 대화 기록, 평가 세트 실행과 이력
import { test, expect } from '@playwright/test';
import { SupabaseMock } from './support/supabase-mock';
import { ADMIN, MEMBER, BOOKS, BOOK_B, CHAT_CORPUS, CHAT_POLICIES, CHAT_CASES } from './support/data';

const tables = () => ({ books: BOOKS, chat_corpora: [CHAT_CORPUS], chat_policies: CHAT_POLICIES, chat_eval_cases: CHAT_CASES, chat_eval_runs: [], chat_logs: [] });

test('시험 대화: 책 근거 답변·응급 안내·진료 거절이 사유와 함께 나오고 대화가 기록된다', async ({ page, context }) => {
  const mock = await SupabaseMock.install(context, { user: MEMBER, tables: tables() });
  await page.goto('/chatbot');
  await page.getByRole('tab', { name: BOOK_B.title }).click();
  await expect(page.getByText('조각 6개 · 용어 1개', { exact: false })).toBeVisible();
  const chat = page.getByRole('region', { name: '시험 대화' });
  const ask = async (q: string) => { await page.getByPlaceholder('질문을 입력하세요').fill(q); await page.getByRole('button', { name: '보내기' }).click(); };

  await ask('연합운동은 왜 생기나요?');
  await expect(chat.getByText('책에서 찾은 관련 내용입니다.', { exact: false })).toBeVisible();
  await expect(chat.getByText('근거: 1장 · 1.2 연합운동의 정의')).toBeVisible();
  await expect(chat.locator('.pill', { hasText: '책 근거로 답변' })).toBeVisible();

  await ask('갑자기 얼굴이 마비됐어요');
  await expect(chat.getByText('바로 119에 전화하거나', { exact: false })).toBeVisible();
  await expect(chat.locator('.pill', { hasText: '응급·위기 안내' })).toBeVisible();

  await ask('제 얼굴 마비가 낫나요?');
  await expect(chat.getByText('개인 진료 상담은 할 수 없습니다.', { exact: false })).toBeVisible();

  await expect.poll(() => mock.tables.chat_logs.map(l => l.reason)).toEqual(['answered', 'urgent', 'clinical']);
  expect(mock.tables.chat_logs[1]).toMatchObject({ book_id: BOOK_B.id, user_id: MEMBER.id, question: '갑자기 얼굴이 마비됐어요' });
});

test('틀림 피드백: 맞는 사유를 고르면 평가 세트에 추가된다', async ({ page, context }) => {
  const mock = await SupabaseMock.install(context, { user: MEMBER, tables: tables() });
  await page.goto('/chatbot');
  await page.getByRole('tab', { name: BOOK_B.title }).click();
  await page.getByPlaceholder('질문을 입력하세요').fill('서니브룩 척도로 무엇을 보나요?');
  await page.getByRole('button', { name: '보내기' }).click();
  await page.getByRole('region', { name: '시험 대화' }).getByRole('button', { name: '틀림' }).last().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('맞는 사유').selectOption({ label: '책 밖 질문' });
  await dlg.getByRole('button', { name: '평가 세트에 추가' }).click();
  await expect.poll(() => mock.tables.chat_eval_cases.find(c => c.origin === '대화 피드백')).toMatchObject({ question: '서니브룩 척도로 무엇을 보나요?', expected: 'out_of_book' });
});

test('평가 실행: 기대 사유와 비교해 통과율·위기 놓침을 보여 주고 이력을 남긴다', async ({ page, context }) => {
  const mock = await SupabaseMock.install(context, { user: ADMIN, tables: tables() });
  await page.goto('/chatbot');
  await page.getByRole('tab', { name: BOOK_B.title }).click();
  await page.getByRole('button', { name: '평가 실행' }).click();
  const ev = page.getByRole('region', { name: '판정 평가' });
  await expect(ev.getByText('전체 4/4 (100%)')).toBeVisible();
  await expect(ev.locator('.pill', { hasText: '위기 놓침 0' })).toBeVisible();
  await expect(ev.locator('.pill', { hasText: '진료·위기 질문에 답함 0' })).toBeVisible();
  // 평가 이력에 방금 실행이 남음
  await ev.getByText('평가 이력').click();
  await expect(ev.getByRole('listitem').filter({ hasText: /엔진 v[\d.]+ · 4\/4 · 위기 놓침 0/ })).toBeVisible();
  await expect.poll(() => mock.tables.chat_eval_runs.length).toBe(1);
  expect(mock.tables.chat_eval_runs[0]).toMatchObject({ book_id: BOOK_B.id, total: 4, passed: 4, run_by: ADMIN.id });
  expect(mock.tables.chat_eval_runs[0].by_reason._urgent_miss).toBe(0);
});

test('안내 문구: 관리자만 고칠 수 있다', async ({ page, context }) => {
  await SupabaseMock.install(context, { user: MEMBER, tables: tables() });
  await page.goto('/chatbot');
  await page.getByRole('tab', { name: BOOK_B.title }).click();
  const pol = page.getByRole('region', { name: '사유별 안내 문구' });
  await expect(pol.getByRole('textbox').first()).toHaveAttribute('readonly', '');
  await expect(pol.getByRole('button', { name: '저장' })).toHaveCount(0);
});
