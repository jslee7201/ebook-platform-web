// E2E(Playwright): 실제로 빌드한 Next.js 앱을 띄우고, Supabase는 e2e/support/supabase-mock.ts가 브라우저에서 가로챕니다.
// - 빌드할 때 Supabase 주소를 가짜 주소로 넣으므로(NEXT_PUBLIC_*), 시험이 운영 DB에 닿지 않습니다.
// - 이미 띄운 서버로 돌리려면 E2E_BASE_URL을 주세요(그 서버도 같은 가짜 주소로 빌드해야 함).
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 3100);
const baseURL = process.env.E2E_BASE_URL || `http://localhost:${PORT}`;
const env = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.e2e.local',
  NEXT_PUBLIC_SUPABASE_KEY: 'e2e-anon-key',
  NEXT_TELEMETRY_DISABLED: '1',
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : {
    // E2E_SKIP_BUILD=1 이면 이미 만든 빌드(.next)로 바로 띄움(CI는 빌드 단계를 따로 둠)
    command: process.env.E2E_SKIP_BUILD
      ? `node scripts/run-next.mjs start -p ${PORT}`
      : `node scripts/run-next.mjs build && node scripts/run-next.mjs start -p ${PORT}`,
    url: baseURL,
    env,
    timeout: 15 * 60_000,   // Windows는 WASM 컴파일러라 빌드가 느림
    reuseExistingServer: !process.env.CI,
    stdout: 'pipe',
  },
});
