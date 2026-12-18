// P-01 원고 입력: 파일을 고르면 바로 쪽별 글자층 검사 → 글자층 없음·깨짐 쪽만 OCR 대상, 추출 가능한 원본 요청
// pdf.js는 화면이 CDN에서 부르는 것과 같은 판(3.11.174)을 node_modules에서 대신 줍니다.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { SupabaseMock } from './support/supabase-mock';
import { MEMBER, BOOKS } from './support/data';

const sample = (n: string) => path.resolve(__dirname, '../../samples', n);

test.beforeEach(async ({ context }) => {
  await SupabaseMock.install(context, { user: MEMBER, tables: { books: BOOKS, manuscripts: [] } });
});

test('글자층이 정상인 PDF: 파일을 고르자마자 검사, 모든 쪽 정상 → 추출 가능, OCR 단계 없음', async ({ page }) => {
  await page.goto('/manuscripts');
  await page.getByLabel('종류').selectOption({ index: 0 });
  await page.locator('input#file').setInputFiles(sample('twocol_sample.pdf'));
  await expect(page.locator('.pill', { hasText: '추출 가능' })).toBeVisible();
  await expect(page.locator('.pill', { hasText: /^2쪽$/ })).toBeVisible();
  await expect(page.getByLabel('쪽별 상태').getByText(/쪽$/)).toHaveCount(2);
  await expect(page.locator('#sample')).toContainText('세포는 생명체를 이루는');
  await expect(page.getByRole('heading', { name: '2. OCR' })).toHaveCount(0);
  await expect(page.getByText('추출 가능한 원본 요청 필요')).toHaveCount(0);
});

test('글자층이 없는 PDF(스캔본): 모든 쪽이 OCR 대상, 원본 요청 표시, OCR 단계가 열린다', async ({ page }) => {
  await page.goto('/manuscripts');
  await page.locator('input#file').setInputFiles(sample('ocr_sample.pdf'));
  await expect(page.locator('.pill.bad', { hasText: '텍스트층 없음' })).toBeVisible();
  await expect(page.locator('.pill', { hasText: 'OCR 대상 2쪽' })).toBeVisible();
  await expect(page.getByText('추출 가능한 원본 요청 필요')).toBeVisible();
  await expect(page.getByRole('heading', { name: '2. OCR' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'OCR 실행' })).toBeEnabled();
});

test('HWPX·DOCX는 구조화 원고라 OCR 없이 보관·변환으로', async ({ page }) => {
  await page.goto('/manuscripts');
  await page.locator('input#file').setInputFiles({ name: 'ch02.hwpx', mimeType: 'application/hwp+zip', buffer: Buffer.from('PK') });
  await expect(page.locator('.pill.ok', { hasText: '구조화 원고' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '2. OCR' })).toHaveCount(0);
});
