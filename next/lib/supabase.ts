// Supabase 연결 (공개용 키: 데이터 보호는 데이터베이스의 행 단위 보안 규칙이 담당)
// Vercel에서는 환경 변수 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_KEY로 바꿀 수 있습니다.
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://xqxtgjammtnsjsiylwht.supabase.co';
const key = process.env.NEXT_PUBLIC_SUPABASE_KEY || 'sb_publishable_HEaV6cNVmjPzc3hn-GgJNg_nStWKOAQ';

export const sb = createClient(url, key);
