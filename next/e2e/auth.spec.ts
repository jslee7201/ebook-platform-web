// 로그인·가입 승인·회원 전용 화면 (운영 원칙: 로그인한 관리자 승인 사용자만 데이터 열람, 저자 가이드만 공개)
import { test, expect } from '@playwright/test';
import { SupabaseMock } from './support/supabase-mock';
import { ADMIN, MEMBER, PENDING, DASHBOARD_TABLES } from './support/data';

test('로그인 전: 홈은 로그인 화면이고 단계 메뉴가 없다', async ({ page, context }) => {
  await SupabaseMock.install(context, { users: [MEMBER] });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '제작 단계' })).toHaveCount(0);
});

test('로그인 전: 회원 화면 주소로 바로 들어가면 홈(로그인)으로 돌려보낸다', async ({ page, context }) => {
  await SupabaseMock.install(context, { users: [MEMBER] });
  for (const path of ['/glossary', '/rights', '/manuscripts']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible();
  }
});

test('저자 원고 작성 가이드는 로그인 없이 열린다', async ({ page, context }) => {
  await SupabaseMock.install(context);
  await page.goto('/author-guide');
  await expect(page).toHaveURL(/\/author-guide$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: '로그인' })).toHaveCount(0);
});

test('틀린 비밀번호는 거절하고, 맞는 계정은 대시보드로 들어간다', async ({ page, context }) => {
  await SupabaseMock.install(context, { users: [MEMBER], tables: DASHBOARD_TABLES });
  await page.goto('/');
  await page.getByLabel('이메일').fill(MEMBER.email);
  await page.getByLabel('비밀번호').fill('wrong-password');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByText('이메일 또는 비밀번호가 맞지 않습니다.')).toBeVisible();

  await page.getByLabel('비밀번호').fill(MEMBER.password!);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'e-book 제작 흐름' })).toBeVisible();
  await expect(page.locator('#who')).toHaveText(MEMBER.display_name);
  await expect(page.getByRole('navigation', { name: '제작 단계' })).toBeVisible();
});

test('가입 후 승인 대기 사용자는 대기 안내만 보고 회원 화면에 못 들어간다', async ({ page, context }) => {
  await SupabaseMock.install(context, { user: PENDING });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '승인 대기 중' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '제작 단계' })).toHaveCount(0);
  await page.goto('/rights');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: '승인 대기 중' })).toBeVisible();
});

test('관리자는 이름 옆에 관리자 표시, 로그아웃하면 로그인 화면으로', async ({ page, context }) => {
  await SupabaseMock.install(context, { user: ADMIN, tables: DASHBOARD_TABLES });
  await page.goto('/');
  await expect(page.locator('#who')).toHaveText(`${ADMIN.display_name} · 관리자`);
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible();
  await expect(page.locator('#who')).toHaveCount(0);
});
