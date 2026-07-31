-- Optimistic-concurrency guard for the runtime_state row.
-- Concurrent serverless instances read-modify-write the same workspace row; without a
-- version token the last writer silently overwrites the others, dropping reports and
-- audit entries. mutateState() now does a compare-and-swap on this column and retries
-- on conflict instead of clobbering.
alter table if exists public.runtime_state
  add column if not exists version bigint not null default 0;
