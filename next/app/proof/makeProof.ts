// 확인본 만들기: 조판 PDF를 쪽마다 JPEG로 그린다(긴 변 1600px, 품질 0.85, 10MB 넘으면 0.7).
import { getPdfjs } from '@/lib/cdn';
import { fitSize } from '@/lib/proof';

const LONG = 1600;
const Q = 0.85;
const Q_SMALL = 0.7;
const LIMIT = 10 * 1024 * 1024;

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((ok, fail) => {
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error('사진으로 바꾸지 못했습니다.'))), 'image/jpeg', quality);
  });
}

/** PDF 쪽 수만 읽는다(예상 용량 안내용). */
export async function countPdfPages(file: File): Promise<number> {
  const lib = await getPdfjs();
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  try {
    return pdf.numPages as number;
  } finally {
    pdf.destroy();
  }
}

/** 쪽마다 JPEG를 만들어 onEach로 넘긴다. 쪽 수를 돌려준다. */
export async function renderPdfToJpegs(
  file: File,
  onEach: (page: number, total: number, blob: Blob, w: number, h: number) => Promise<void>,
): Promise<number> {
  const lib = await getPdfjs();
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const canvas = document.createElement('canvas');
  try {
    const total = pdf.numPages as number;
    for (let n = 1; n <= total; n++) {
      const page = await pdf.getPage(n);
      try {
        const base = page.getViewport({ scale: 1 });
        const size = fitSize(base.width * 4, base.height * 4, LONG); // 충분히 크게 잡은 뒤 긴 변 1600으로
        const viewport = page.getViewport({ scale: size.w / base.width });
        canvas.width = size.w;
        canvas.height = size.h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('캔버스를 쓸 수 없습니다.');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, size.w, size.h);
        await page.render({ canvasContext: ctx, viewport }).promise;
        let blob = await toBlob(canvas, Q);
        if (blob.size > LIMIT) blob = await toBlob(canvas, Q_SMALL);
        await onEach(n, total, blob, size.w, size.h);
      } finally {
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    return total;
  } finally {
    pdf.destroy();
  }
}
