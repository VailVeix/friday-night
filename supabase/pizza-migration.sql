-- Run after the watch API and roster migrations to enable the Pizza Tracker.
begin;

create table if not exists watch_private.pizza_orders (
  id uuid primary key,
  restaurant text not null check(length(btrim(restaurant)) between 1 and 120),
  ordered_on date not null,
  recorded_by text not null,
  created_at timestamptz not null default now()
);
create table if not exists watch_private.pizza_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references watch_private.pizza_orders(id) on delete cascade,
  position smallint not null check(position between 1 and 24),
  label text not null check(length(btrim(label)) between 1 and 160),
  unique(order_id,position)
);
create table if not exists watch_private.pizza_reviews (
  item_id uuid not null references watch_private.pizza_items(id) on delete cascade,
  name text not null,
  rating smallint not null check(rating between 1 and 5),
  notes text not null default '' check(length(notes) <= 500),
  primary key(item_id,name)
);

alter table watch_private.pizza_orders enable row level security;
alter table watch_private.pizza_items enable row level security;
alter table watch_private.pizza_reviews enable row level security;
revoke all on watch_private.pizza_orders, watch_private.pizza_items, watch_private.pizza_reviews
  from public, anon, authenticated;

create or replace function public.watch_pizza(p_code text,p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text := p_payload->>'name';
  v_id uuid;
  v_ordered_on date;
  v_restaurant text := btrim(p_payload->>'restaurant');
  v_notes text := btrim(coalesce(p_payload->>'notes',''));
begin
  perform public.watch_api(p_code,'authorize');
  if p_action is distinct from 'list' then
    if not exists(select 1 from watch_private.people where name=v_name) then
      raise exception 'Choose a name from the group roster';
    end if;
    if (p_payload->>'id') is null then raise exception 'Missing order or pizza ID'; end if;
    v_id := (p_payload->>'id')::uuid;
  end if;

  if p_action='add' then
    if v_restaurant is null or length(v_restaurant) not between 1 and 120 then
      raise exception 'Enter a restaurant name up to 120 characters';
    end if;
    if coalesce(p_payload->>'ordered_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'Choose the order date';
    end if;
    v_ordered_on := (p_payload->>'ordered_on')::date;
    if jsonb_typeof(p_payload->'items') is distinct from 'array' then
      raise exception 'Enter pizza names';
    end if;
    if jsonb_array_length(p_payload->'items') not between 1 and 24
      or exists(select 1 from jsonb_array_elements(p_payload->'items') item(value)
                where jsonb_typeof(value) is distinct from 'string'
                  or length(btrim(value #>> '{}')) not between 1 and 160) then
      raise exception 'Enter 1–24 pizza names up to 160 characters each';
    end if;

    insert into watch_private.pizza_orders(id,restaurant,ordered_on,recorded_by)
    values(v_id,v_restaurant,v_ordered_on,v_name)
    on conflict(id) do nothing;

    -- A retry with the same ID returns the original order without adding more items.
    if found then
      insert into watch_private.pizza_items(order_id,position,label)
      select v_id,ordinality,btrim(label)
      from jsonb_array_elements_text(p_payload->'items') with ordinality as item(label,ordinality);
    end if;
  elsif p_action='rate' then
    if coalesce(p_payload->>'rating','') !~ '^[1-5]$' or length(v_notes)>500 then
      raise exception 'Choose a rating from 1 to 5 and keep notes under 500 characters';
    end if;
    if not exists(select 1 from watch_private.pizza_items where id=v_id) then
      raise exception 'Pizza not found';
    end if;
    insert into watch_private.pizza_reviews(item_id,name,rating,notes)
    values(v_id,v_name,(p_payload->>'rating')::smallint,v_notes)
    on conflict(item_id,name) do update set rating=excluded.rating,notes=excluded.notes;
  elsif p_action is distinct from 'list' then
    raise exception 'Unknown pizza action';
  end if;

  return jsonb_build_object(
    'people',public.watch_people(),
    'orders',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',o.id,'restaurant',o.restaurant,'ordered_on',o.ordered_on,
        'items',coalesce((
          select jsonb_agg(jsonb_build_object(
            'id',i.id,'label',i.label,
            'reviews',coalesce((
              select jsonb_agg(jsonb_build_object('name',r.name,'rating',r.rating,'notes',r.notes) order by r.name)
              from watch_private.pizza_reviews r where r.item_id=i.id
            ),'[]'::jsonb)
          ) order by i.position)
          from watch_private.pizza_items i where i.order_id=o.id
        ),'[]'::jsonb)
      ) order by o.ordered_on desc,o.created_at desc,o.id)
      from watch_private.pizza_orders o
    ),'[]'::jsonb)
  );
end;
$$;

revoke all on function public.watch_pizza(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.watch_pizza(text,text,jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
