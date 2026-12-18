// 브라우저 전용 엔진(HWPX·DOCX 변환기)이 쓰는 DOMParser를 Node에 붙입니다.
// 이 파일을 import하면 전역 DOMParser가 생깁니다(한 번만).
import { JSDOM } from 'jsdom';

const g = globalThis as unknown as { DOMParser?: unknown };
if (!g.DOMParser) g.DOMParser = new JSDOM('').window.DOMParser;
