-- 2026-12-18 대화 문단: 블록 종류에 대화(dialog) 추가
-- 운영 적용: 미적용 (사용자 승인 후 적용, UI 배포 전에 먼저)
alter table public.structured_blocks drop constraint structured_blocks_type_check;
alter table public.structured_blocks add constraint structured_blocks_type_check check (type = any (array[
 'heading','para','caption','label','list','drop','h1','h2','h3','h4','lead','figure','table','box','activity','ref',
 'part','break','skip','dialog']::text[]));
