// 홈 대시보드와 단계별 메뉴(제작 5단계 · 기능 15+개 · 지금 할 일)
import { test, expect } from '@playwright/test';
import { SupabaseMock } from './support/supabase-mock';
import { MEMBER, DASHBOARD_TABLES } from './support/data';
import { STAGES } from '../lib/stages';

test.beforeEach(async ({ context }) => {
  await SupabaseMock.install(context, { user: MEMBER, tables: DASHBOARD_TABLES });
});

test('제작 5단계와 단계별 기능이 모두 보이고 현황 숫자가 DB와 맞다', async ({ page }) => {
  await page.goto('/');
  for (const s of STAGES) {
    const sec = page.getByRole('region', { name: s.title });
    await expect(sec).toBeVisible();
    for (const it of s.items) await expect(sec.getByRole('link', { name: new RegExp(it.name) })).toBeVisible();
  }
  const kpi = page.getByLabel('현황');
  await expect(kpi.getByText('책 (종)')).toBeVisible();
  await expect(kpi.locator('.kpi').nth(0).locator('b')).toHaveText('2');   // 책
  await expect(kpi.locator('.kpi').nth(1).locator('b')).toHaveText('2');   // 원고
  await expect(kpi.locator('.kpi').nth(3).locator('b')).toHaveText(String(DASHBOARD_TABLES.glossary_terms.length));
});

test('지금 할 일: 사람이 처리할 일만 숫자와 함께 모으고, 누르면 그 화면으로', async ({ page }) => {
  await page.goto('/');
  const todo = page.getByRole('region', { name: '지금 할 일' });
  await expect(todo.getByText('스타일 가이드 잠금', { exact: false })).toBeVisible();
  await expect(todo.getByText('원서 의문점 감수 판정')).toBeVisible();
  await expect(todo.getByText('그림 권리(출처·허락) 확인')).toBeVisible();
  await expect(todo.getByText('KMA 의학용어집 대조')).toBeVisible();
  await expect(todo.getByText('PDF 변환 확인이 끝나지 않은 원고')).toBeVisible();
  // 배지 숫자
  const queries = page.getByRole('region', { name: '검수' }).getByRole('link', { name: /원서 의문점/ });
  await expect(queries.locator('.badge')).toHaveText('감수 2');
  await expect(page.getByRole('region', { name: '편집' }).getByRole('link', { name: /KMA 대조/ }).locator('.badge')).toHaveText(`미확인 ${DASHBOARD_TABLES.glossary_terms.length}`);
  // 할 일에서 바로 이동
  await todo.getByRole('link', { name: /원서 의문점 감수 판정/ }).click();
  await expect(page).toHaveURL(/\/queries$/);
});

test('상단 단계 메뉴로 이동하면 진행 막대에 지금 단계가, 기능 탭에 지금 화면이 표시된다', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: '제작 단계' });
  await nav.getByText('출간·2차 산출물').click();
  await nav.getByRole('menuitem', { name: /권리 게이트/ }).click();
  await expect(page).toHaveURL(/\/rights$/);
  await expect(page.getByRole('heading', { name: '권리 게이트', level: 1 })).toBeVisible();

  const steps = page.locator('.stagebar').getByRole('list', { name: '제작 단계' });
  await expect(steps.locator('[aria-current="step"]')).toContainText('출간·2차 산출물');
  const tabs = page.getByRole('tablist', { name: '출간·2차 산출물 기능' });
  await expect(tabs.getByRole('tab', { name: '권리 게이트' })).toHaveAttribute('aria-selected', 'true');
  await tabs.getByRole('tab', { name: '그림 대장' }).click();
  await expect(page).toHaveURL(/\/figures$/);
  await expect(tabs.getByRole('tab', { name: '그림 대장' })).toHaveAttribute('aria-selected', 'true');
});

test('모든 메뉴 화면이 회원에게 열린다(빈 데이터에서도 오류 없이)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  for (const it of STAGES.flatMap(s => s.items)) {
    await page.goto(`/${it.slug}`);
    await expect(page.getByRole('tablist').getByRole('tab', { name: it.name })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('main h1').first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});
