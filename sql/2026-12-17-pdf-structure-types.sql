-- 2026-12-17 PDF 원고 제목 단계: 블록 종류에 부(part)·장면 구분(break)·뺌(skip) 추가
-- 운영 적용: 2026-12-17 (사용자 승인), migration structured_blocks_type_pdf_structure
alter table public.structured_blocks drop constraint structured_blocks_type_check;
alter table public.structured_blocks add constraint structured_blocks_type_check check (type = any (array[
 'heading','para','caption','label','list','drop','h1','h2','h3','h4','lead','figure','table','box','activity','ref',
 'part','break','skip']::text[]));
