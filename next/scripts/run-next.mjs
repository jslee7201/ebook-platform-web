// 이 PC(Windows)는 보안 정책이 Next.js 네이티브 컴파일러(.node)를 막아서, WASM 컴파일러와 webpack으로 돌립니다.
// Vercel(리눅스)이나 다른 PC에서는 아무것도 바꾸지 않고 그대로 next를 실행합니다.
// 사용: node scripts/run-next.mjs dev | build | start
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const env = { ...process.env };

if (process.platform === 'win32' && !env.NEXT_NATIVE) {
  env.NEXT_TEST_WASM_DIR = path.dirname(require.resolve('@next/swc-wasm-nodejs/package.json'));
  if (['dev', 'build'].includes(args[0]) && !args.includes('--webpack')) args.push('--webpack'); // Turbopack은 네이티브 전용
}

const bin = require.resolve('next/dist/bin/next');
const child = spawn(process.execPath, [bin, ...args], { stdio: 'inherit', env });
child.on('exit', code => process.exit(code ?? 1));
