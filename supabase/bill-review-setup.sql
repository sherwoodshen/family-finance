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

alter table public.transactions add column if not exists bill_source_ids uuid[];
create index if not exists transactions_bill_source_ids_idx
    on public.transactions using gin (bill_source_ids) where bill_source_ids is not null;

create or replace function public.guard_bill_source_overlap() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
    source_ids uuid[] := coalesce(new.bill_source_ids, array[new.id]);
    source_id uuid;
begin
    -- Lock original IDs in a shared order so simultaneous overlapping imports serialize.
    for source_id in select distinct unnest(source_ids) as id order by id loop
        perform pg_advisory_xact_lock(hashtextextended(source_id::text, 6613));
    end loop;
    if exists (
        select 1 from public.transactions t where t.id <> new.id
          and (t.id = any(source_ids) or (t.bill_source_ids is not null and t.bill_source_ids && source_ids))
    ) then
        raise sqlstate 'PT422' using message = 'Bill source already recorded';
    end if;
    return new;
end;
$$;
revoke all on function public.guard_bill_source_overlap() from public, anon, authenticated;
drop trigger if exists guard_bill_source_overlap on public.transactions;
create trigger guard_bill_source_overlap before insert or update of bill_source_ids on public.transactions
    for each row execute function public.guard_bill_source_overlap();

create or replace function public.apply_bill_review(
    batch_id text, expected_revision integer, item_ids text[], action text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    batch public.bill_review_batches%rowtype;
    transaction_row public.transactions%rowtype;
    item_id text;
    item jsonb;
    item_index integer;
    expected_decision text;
    next_decision text;
    member_name text;
    details text;
    item_tags text[];
    source_ids uuid[];
    changed jsonb := '[]'::jsonb;
    removed jsonb := '[]'::jsonb;
begin
    if auth.uid() is null or action is null or action not in ('save', 'skip', 'undo')
        or coalesce(cardinality(item_ids), 0) not between 1 and 20
        or (action <> 'save' and cardinality(item_ids) <> 1) then
        raise exception 'Invalid review action';
    end if;

    select * into batch from public.bill_review_batches
      where owner_id = auth.uid() and id = batch_id for update;
    if not found or batch.revision is distinct from expected_revision then
        raise sqlstate 'PT409' using message = 'Review batch changed';
    end if;
    select name into strict member_name from public.members where id = batch.member_id::uuid;

    foreach item_id in array item_ids loop
        select value, ordinality::integer - 1 into item, item_index
          from jsonb_array_elements(batch.payload->'items') with ordinality
          where value->>'id' = item_id;
        if not found then raise exception 'Review item not found'; end if;

        expected_decision := 'pending';
        if action = 'undo' then
            expected_decision := batch.payload->'lastAction'->>'decision';
            if (batch.payload->'lastAction'->>'id') is distinct from item_id
                or coalesce(expected_decision, '') not in ('saved', 'skipped') then
                raise sqlstate 'PT409' using message = 'Review item cannot be undone';
            end if;
        end if;
        if (item->>'decision') is distinct from expected_decision then
            raise sqlstate 'PT409' using message = 'Review item changed';
        end if;

        source_ids := null;
        if jsonb_typeof(item->'mergedItems') = 'array' then
            source_ids := array(select (line->>'id')::uuid from jsonb_array_elements(item->'mergedItems') as line);
        end if;
        details := coalesce(nullif(concat_ws(case when source_ids is null then ' · ' else chr(10) end, nullif(btrim(item->>'merchant'), ''),
            case when btrim(item->>'description') <> btrim(item->>'merchant')
                then nullif(btrim(item->>'description'), '') end), ''), item->>'category');
        if coalesce(item->>'time', '') <> '' then details := details || ' · ' || (item->>'time'); end if;
        item_tags := array(select jsonb_array_elements_text(coalesce(item->'tags', '[]'::jsonb)));

        if action = 'save' then
            if coalesce((item->>'reviewOnly')::boolean, false)
                or coalesce((item->>'amountCents')::numeric, 0) <= 0
                or not exists (select 1 from public.categories c where c.name = item->>'category' and c.type = item->>'type') then
                raise exception 'Review item requires validation';
            end if;
            insert into public.transactions (id, date, amount, type, category, description, tags, "userId", "userName", bill_source_ids)
              values (item_id::uuid, item->>'date', (item->>'amountCents')::numeric / 100,
                item->>'type', item->>'category', details, item_tags, batch.member_id, member_name, source_ids)
              on conflict (id) do nothing returning * into transaction_row;
            if found then
                next_decision := 'saved';
                changed := changed || jsonb_build_array(to_jsonb(transaction_row));
            else
                next_decision := 'duplicate';
            end if;
        elsif action = 'skip' then
            next_decision := case when exists (select 1 from public.transactions where id = item_id::uuid)
                then 'duplicate' else 'skipped' end;
        else
            if expected_decision = 'saved' then
                delete from public.transactions
                  where id = item_id::uuid and "userId" = batch.member_id
                    and date = item->>'date' and amount = (item->>'amountCents')::numeric / 100
                    and type = item->>'type' and category = item->>'category'
                    and description = details and tags = item_tags;
                if not found and exists (select 1 from public.transactions where id = item_id::uuid) then
                    raise sqlstate 'PT409' using message = 'Ledger entry has changed';
                end if;
                removed := removed || jsonb_build_array(item_id);
            end if;
            next_decision := 'pending';
        end if;

        batch.payload := jsonb_set(batch.payload, array['items', item_index::text, 'decision'], to_jsonb(next_decision));
        if next_decision in ('saved', 'skipped') then
            batch.payload := jsonb_set(batch.payload, '{lastAction}', jsonb_build_object('id', item_id, 'decision', next_decision));
        elsif action = 'undo' then
            batch.payload := batch.payload - 'lastAction';
        end if;
    end loop;

    update public.bill_review_batches set payload = batch.payload, revision = batch.revision + 1,
        pending = jsonb_path_exists(batch.payload, '$.items[*] ? (@.decision == "pending")'),
        updated_at = now()
      where owner_id = batch.owner_id and id = batch.id;
    return jsonb_build_object('session', batch.payload || jsonb_build_object('revision', batch.revision + 1),
        'transactions', changed, 'removed', removed);
end;
$$;

revoke all on function public.apply_bill_review(text, integer, text[], text) from public, anon;
grant execute on function public.apply_bill_review(text, integer, text[], text) to authenticated;
