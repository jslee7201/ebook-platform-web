// 브라우저 전용 큰 라이브러리(pdf.js, tesseract.js)는 기존 사이트와 같은 판을 CDN에서 필요할 때 한 번만 불러옵니다.
// (번들에 넣으면 빌드가 무거워지고, 이 PC의 WASM 컴파일러로는 특히 느립니다.)
const loading = new Map<string, Promise<void>>();

export function loadScript(src: string): Promise<void> {
  if (!loading.has(src)) {
    loading.set(src, new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => ok();
      s.onerror = () => { loading.delete(src); fail(new Error(`불러오지 못했습니다: ${src}`)); };
      document.head.appendChild(s);
    }));
  }
  return loading.get(src)!;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function getPdfjs(): Promise<any> {
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
  const lib = (window as any).pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  return lib;
}

export async function getTesseract(): Promise<any> {
  await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js');
  return (window as any).Tesseract;
}
