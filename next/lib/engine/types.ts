// 옮겨 온 JS 엔진의 타입(필요한 만큼만)
export type BBox = { x: number; y: number; w: number; h: number };
export type Block = { seq: number; page: number; type: string; text: string; bbox?: BBox | null; flags?: string[]; edited?: boolean; meta?: Record<string, unknown> | null };
