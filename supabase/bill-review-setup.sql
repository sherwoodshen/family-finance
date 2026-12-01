-- Apply in the project's SQL editor before enabling cloud bill review.
create table if not exists public.bill_review_batches (
    owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    id text not null check (char_length(id) between 1 and 64),
    member_id text not null,
    payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload->>'id' = id),
    revision integer not null check (revision > 0),
    pending boolean not null,
    updated_at timestamptz not null default now(),
    primary key (owner_id, id)
);

create index if not exists bill_review_batches_pending_idx
    on public.bill_review_batches (owner_id, member_id, updated_at desc) where pending;

alter table public.bill_review_batches enable row level security;
revoke all on public.bill_review_batches from public, anon, authenticated;
grant select, insert on public.bill_review_batches to authenticated;
grant update (payload, revision, pending, updated_at) on public.bill_review_batches to authenticated;

drop policy if exists bill_review_owner on public.bill_review_batches;
create policy bill_review_owner on public.bill_review_batches for all to authenticated
    using (owner_id = (select auth.uid()) and member_id = (select auth.jwt()->'app_metadata'->>'bill_member_id'))
    with check (owner_id = (select auth.uid()) and member_id = (select auth.jwt()->'app_metadata'->>'bill_member_id'));
