// 다음 쪽으로 이어진 표 위에 머리줄을 되풀이함. Paged.js에는 이 기능이 없어 처리기를 등록함.
// layout은 쪽이 넘쳤는지 재기 직전에 불리므로 머리줄 높이까지 넣고 쪽을 나눔(글이 잘리지 않음).
// 엔진(layoutengine.js)은 고치지 않음: <head>에 넣은 스크립트가 window.Paged가 정해지는 순간을 잡아 등록함.

/** iframe 안에서 실행됨(글자로 옮기므로 바깥 이름을 쓰지 않음) */
export function repeatHead(wrapper: ParentNode, source: ParentNode | null): void {
  wrapper.querySelectorAll<HTMLElement>('table[data-split-from]').forEach(t => {
    if (t.querySelector('thead')) return;
    const src = source && source.querySelector('[data-ref="' + t.dataset.splitFrom + '"]');
    const head = src && src.querySelector('thead');
    if (!head) return;
    const copy = head.cloneNode(true) as HTMLElement;
    // 앞쪽에 놓인 같은 표의 칸 너비를 따름. 자동 너비라 이 쪽에 더 넓어야 하는 칸이 있으면 브라우저가 넓혀 줌
    const parts = Array.from(t.ownerDocument.querySelectorAll('table[data-ref="' + t.dataset.ref + '"]')), prev = parts[parts.indexOf(t) - 1];
    const from = prev ? prev.querySelectorAll<HTMLElement>('thead tr:first-child > th') : [], to = copy.querySelectorAll<HTMLElement>('tr:first-child > th');
    if (from.length === to.length) to.forEach((c, i) => { c.style.boxSizing = 'border-box'; c.style.width = from[i].offsetWidth + 'px'; });
    t.insertBefore(copy, t.firstChild);
  });
}

export const REPEAT_HEAD_SCRIPT = `<script>(function(){var repeat=${repeatHead.toString()},paged;Object.defineProperty(window,'Paged',{configurable:true,get:function(){return paged},set:function(v){paged=v;v.registerHandlers(class extends v.Handler{layout(w){repeat(w,this.chunker&&this.chunker.source)}})}})})()</script>`;

export const hasTableHead = (html: string): boolean => /<thead[\s>]/.test(html);
