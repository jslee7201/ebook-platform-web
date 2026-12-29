/* 가짜 Supabase: 브라우저가 보내는 Supabase 요청(로그인·PostgREST·RPC·실시간)을 Playwright가 가로채 메모리 표로 답합니다.
   - E2E 빌드는 NEXT_PUBLIC_SUPABASE_URL=http://supabase.e2e.local 로 만들어, 가로채지 못한 요청도 운영 DB에 닿지 않습니다.
   - 외부 주소는 막고, 화면이 CDN에서 부르는 pdf.js는 node_modules의 같은 판으로 대신 줍니다.
   - DB 규칙(트리거·행 단위 보안)이 거부하는 경우는 onWrite로 흉내 냅니다. 규칙 자체는 DB 쪽 시험 몫입니다. */
import type { BrowserContext, Route, WebSocketRoute } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const SUPABASE_URL = 'http://supabase.e2e.local';
export const STORAGE_KEY = 'sb-supabase-auth-token';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
export type Role = 'admin' | 'member' | 'pending';
export type User = { id: string; email: string; password?: string; display_name: string; role: Role };
export type WriteReq = { method: 'POST' | 'PATCH' | 'DELETE'; table: string; body: any; filters: [string, string][]; url: URL };
export type WriteRes = { status: number; body?: any } | undefined;

export type MockOptions = {
  user?: User | null;                 // 로그인한 상태로 시작할 사용자(없으면 로그인 전)
  users?: User[];                     // 로그인 화면에서 쓸 수 있는 계정
  tables?: Record<string, Row[]>;
  rpc?: Record<string, (args: any) => any>;
  onWrite?: (w: WriteReq) => WriteRes; // undefined를 돌려주면 기본 처리(메모리 표에 반영)
};

const pdfjsDir = path.resolve(__dirname, '../../node_modules/pdfjs-dist');

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = (u: User) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp: 4102444800 })}.e2e`;
const authUser = (u: User) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: { provider: 'email' }, user_metadata: { display_name: u.display_name }, created_at: '2026-11-26T00:00:00Z' });
export const sessionOf = (u: User) => ({
  access_token: fakeJwt(u), refresh_token: 'e2e-refresh', token_type: 'bearer', expires_in: 3600 * 24 * 365,
  expires_at: 4102444800, user: authUser(u),
});

// ---------- PostgREST 필터 ----------
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
function parseList(s: string) { return s.replace(/^\(|\)$/g, '').split(',').map(x => x.trim().replace(/^"|"$/g, '')); }
function match(row: Row, col: string, expr: string): boolean {
  const neg = expr.startsWith('not.');
  const e = neg ? expr.slice(4) : expr;
  const i = e.indexOf('.');
  const op = e.slice(0, i), v = e.slice(i + 1), cell = row[col];
  let ok = true;
  switch (op) {
    case 'eq': ok = String(cell) === v; break;
    case 'neq': ok = String(cell) !== v; break;
    case 'is': ok = v === 'null' ? cell == null : String(cell) === v; break;
    case 'in': ok = parseList(v).includes(String(cell)); break;
    case 'ilike': case 'like': ok = new RegExp('^' + v.split('%').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', op === 'ilike' ? 'i' : '').test(String(cell ?? '')); break;
    case 'gt': ok = cell > v; break; case 'gte': ok = cell >= v; break; case 'lt': ok = cell < v; break; case 'lte': ok = cell <= v; break;
    default: ok = true;
  }
  return neg ? !ok : ok;
}
const filtersOf = (u: URL): [string, string][] => [...u.searchParams.entries()].filter(([k]) => !RESERVED.has(k));
const applyFilters = (rows: Row[], f: [string, string][]) => rows.filter(r => f.every(([c, e]) => match(r, c, e)));
function applyOrder(rows: Row[], order: string | null) {
  if (!order) return rows;
  const keys = order.split(',').map(o => { const [c, dir] = o.split('.'); return { c, desc: dir === 'desc' }; });
  return [...rows].sort((a, b) => { for (const k of keys) { const x = a[k.c], y = b[k.c]; if (x === y) continue; const r = x > y ? 1 : -1; return k.desc ? -r : r; } return 0; });
}

export class SupabaseMock {
  tables: Record<string, Row[]>;
  writes: WriteReq[] = [];
  rpcCalls: { fn: string; args: any }[] = [];
  private sockets: WebSocketRoute[] = [];
  private topics = new Map<string, { ws: WebSocketRoute; joinRef: string; bindings: { id: number; table: string }[] }>();
  private nextId = 1000;

  constructor(private ctx: BrowserContext, private o: MockOptions) {
    this.tables = structuredClone(o.tables || {});
    const users = [...(o.users || []), ...(o.user ? [o.user] : [])];
    this.tables.profiles = [...(this.tables.profiles || []), ...users.map(u => ({ id: u.id, display_name: u.display_name, role: u.role }))];
  }

  static async install(ctx: BrowserContext, o: MockOptions = {}) {
    const m = new SupabaseMock(ctx, o);
    await m.setup();
    return m;
  }

  private users(): User[] { return [...(this.o.users || []), ...(this.o.user ? [this.o.user] : [])]; }

  private async setup() {
    const ctx = this.ctx;
    // 1) 맨 마지막 순서: 앱 서버 말고는 모두 막음 (Playwright는 나중에 등록한 route를 먼저 봄)
    await ctx.route('**/*', route => {
      const u = new URL(route.request().url());
      if (['localhost', '127.0.0.1'].includes(u.hostname)) return route.continue();
      return route.abort('blockedbyclient');
    });
    await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await ctx.route(/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\/3\.11\.174\/(pdf(\.worker)?\.min\.js)$/, (r: Route) => {
      const name = /pdf\.worker\.min\.js$/.test(r.request().url()) ? 'pdf.worker.min.js' : 'pdf.min.js';
      return r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(path.join(pdfjsDir, 'build', name)) });
    });
    await ctx.route(`${SUPABASE_URL}/**`, r => this.handle(r));
    await ctx.routeWebSocket(/supabase\.e2e\.local\/realtime/, ws => this.socket(ws));
    if (this.o.user) {
      const s = sessionOf(this.o.user);
      await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('e2e-boot')) { localStorage.setItem(k, v); sessionStorage.setItem('e2e-boot', '1'); } }, [STORAGE_KEY, JSON.stringify(s)] as const);
    }
  }

  private json(route: Route, status: number, body: any, headers: Record<string, string> = {}) {
    return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...headers }, body: body === undefined ? '' : JSON.stringify(body) });
  }

  private async handle(route: Route) {
    const req = route.request(), u = new URL(req.url()), method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' } });
    const p = u.pathname;
    // ---- 인증 ----
    if (p === '/auth/v1/token') {
      const b = req.postDataJSON() || {};
      const found = this.users().find(x => x.email === b.email && (x.password ?? 'password123') === b.password);
      if (!found) return this.json(route, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      return this.json(route, 200, sessionOf(found));
    }
    if (p === '/auth/v1/user') {
      const tok = (req.headers()['authorization'] || '').replace(/^Bearer /, '');
      const found = this.users().find(x => fakeJwt(x) === tok);
      return found ? this.json(route, 200, authUser(found)) : this.json(route, 401, { code: 401, msg: 'invalid JWT' });
    }
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (p.startsWith('/storage/v1/')) return this.json(route, 404, { error: 'not_found', message: 'E2E: 저장소는 흉내 내지 않습니다' });
    // ---- RPC ----
    const rpc = p.match(/^\/rest\/v1\/rpc\/(.+)$/);
    if (rpc) {
      const args = req.postDataJSON() || {};
      this.rpcCalls.push({ fn: rpc[1], args });
      const fn = this.o.rpc?.[rpc[1]];
      return this.json(route, 200, fn ? fn(args) : []);
    }
    // ---- 표 ----
    const tm = p.match(/^\/rest\/v1\/([^/]+)$/);
    if (!tm) return this.json(route, 404, { message: 'E2E: 모르는 주소 ' + p });
    const table = tm[1], rows = (this.tables[table] ||= []);
    const filters = filtersOf(u), accept = req.headers()['accept'] || '', prefer = req.headers()['prefer'] || '';
    const single = accept.includes('vnd.pgrst.object');
    const reply = (data: Row[], status = 200) => {
      if (single) return data.length === 1 ? this.json(route, status, data[0]) : this.json(route, 406, { code: 'PGRST116', message: `JSON object requested, multiple (or no) rows returned`, details: `The result contains ${data.length} rows`, hint: null });
      return this.json(route, status, data, { 'content-range': data.length ? `0-${data.length - 1}/${data.length}` : '*/0' });
    };

    if (method === 'GET' || method === 'HEAD') {
      let out = applyOrder(applyFilters(rows, filters), u.searchParams.get('order'));
      const off = +(u.searchParams.get('offset') || 0), lim = u.searchParams.get('limit');
      const total = out.length;
      out = out.slice(off, lim ? off + +lim : undefined);
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `${total ? `0-${total - 1}` : '*'}/${total}` } });
      return reply(out);
    }

    const body = req.postDataJSON();
    const w: WriteReq = { method: method as WriteReq['method'], table, body, filters, url: u };
    this.writes.push(w);
    const custom = this.o.onWrite?.(w);
    if (custom) return this.json(route, custom.status, custom.body);
    const ret = prefer.includes('return=representation');
    if (method === 'POST') {
      const list = (Array.isArray(body) ? body : [body]).map(r => ({ id: r.id ?? this.nextId++, created_at: new Date().toISOString(), ...r }));
      const conflict = u.searchParams.get('on_conflict')?.split(',') || (prefer.includes('resolution=merge-duplicates') ? ['id'] : null);
      for (const r of list) {
        const i = conflict ? rows.findIndex(x => conflict.every(c => x[c] === r[c])) : -1;
        if (i >= 0) rows[i] = { ...rows[i], ...r }; else rows.push(r);
      }
      return ret ? reply(list, 201) : route.fulfill({ status: 201, headers: { 'access-control-allow-origin': '*' } });
    }
    if (method === 'PATCH') {
      const hit = applyFilters(rows, filters);
      hit.forEach(r => { Object.assign(r, body); if ('version' in r) r.version++; });
      return ret ? reply(hit) : route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    }
    if (method === 'DELETE') {
      const hit = applyFilters(rows, filters);
      this.tables[table] = rows.filter(r => !hit.includes(r));
      return ret ? reply(hit) : route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    }
    return this.json(route, 405, { message: 'E2E: 지원하지 않는 방식 ' + method });
  }

  // ---------- 실시간(Phoenix 채널) ----------
  private socket(ws: WebSocketRoute) {
    this.sockets.push(ws);
    ws.onMessage(raw => {
      let m: any; try { m = JSON.parse(String(raw)); } catch { return; }
      const arr = Array.isArray(m);
      const [joinRef, ref, topic, event, payload] = arr ? m : [m.join_ref, m.ref, m.topic, m.event, m.payload];
      const send = (ev: string, pl: any) => ws.send(JSON.stringify(arr ? [joinRef, ref, topic, ev, pl] : { join_ref: joinRef, ref, topic, event: ev, payload: pl }));
      if (event === 'phx_join') {
        const pcs = (payload?.config?.postgres_changes || []).map((c: any, i: number) => ({ ...c, id: i + 1 }));
        this.topics.set(topic, { ws, joinRef, bindings: pcs.map((c: any) => ({ id: c.id, table: c.table })) });
        send('phx_reply', { status: 'ok', response: { postgres_changes: pcs } });
      } else if (event === 'heartbeat' || event === 'access_token' || event === 'phx_leave') {
        send('phx_reply', { status: 'ok', response: {} });
      }
    });
  }

  /** 다른 사람이 DB를 바꾼 것처럼 실시간 변경을 보냄 */
  pushChange(table: string, type: 'INSERT' | 'UPDATE' | 'DELETE', record: Row, old: Row = {}) {
    for (const [topic, t] of this.topics) {
      const ids = t.bindings.filter(b => b.table === table || b.table === '*').map(b => b.id);
      if (!ids.length) continue;
      const columns = Object.keys(record).map(name => ({ name, type: typeof record[name] === 'number' ? 'int8' : typeof record[name] === 'boolean' ? 'bool' : 'text' }));
      t.ws.send(JSON.stringify([null, null, topic, 'postgres_changes', { ids, data: { schema: 'public', table, type, commit_timestamp: new Date().toISOString(), columns, record, old_record: old, errors: null } }]));
    }
  }
  joinedTables() { return [...this.topics.values()].flatMap(t => t.bindings.map(b => b.table)); }
}
