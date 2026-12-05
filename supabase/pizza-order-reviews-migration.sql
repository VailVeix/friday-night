-- Run after pizza-migration.sql.
begin;

create table if not exists watch_private.pizza_order_reviews (
  order_id uuid not null references watch_private.pizza_orders(id) on delete cascade,
  name text not null,
  rating smallint not null check(rating between 1 and 5),
  notes text not null default '' check(length(notes) <= 500),
  primary key(order_id,name)
);
alter table watch_private.pizza_order_reviews enable row level security;
revoke all on watch_private.pizza_order_reviews from public, anon, authenticated;

create or replace function public.watch_pizza_history(p_code text,p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_state jsonb;
  v_orders jsonb;
  v_order_id uuid;
  v_name text := p_payload->>'name';
  v_notes text := btrim(coalesce(p_payload->>'notes',''));
begin
  if p_action='rate_order' then
    v_state := public.watch_pizza(p_code,'list');
    if not exists(select 1 from watch_private.people where name=v_name) then
      raise exception 'Choose a name from the group roster';
    end if;
    v_order_id := (p_payload->>'id')::uuid;
    if not exists(select 1 from watch_private.pizza_orders where id=v_order_id) then
      raise exception 'Order not found';
    end if;
    if coalesce(p_payload->>'rating','') !~ '^[1-5]$' or length(v_notes)>500 then
      raise exception 'Choose a rating from 1 to 5 and keep notes under 500 characters';
    end if;
    insert into watch_private.pizza_order_reviews(order_id,name,rating,notes)
      values(v_order_id,v_name,(p_payload->>'rating')::smallint,v_notes)
      on conflict(order_id,name) do update set rating=excluded.rating,notes=excluded.notes;
  else
    v_state := public.watch_pizza(p_code,p_action,p_payload);
  end if;

  select coalesce(jsonb_agg(entry.order_data || jsonb_build_object('reviews',coalesce((
      select jsonb_agg(jsonb_build_object('name',r.name,'rating',r.rating,'notes',r.notes) order by r.name)
      from watch_private.pizza_order_reviews r
      where r.order_id=(entry.order_data->>'id')::uuid
    ),'[]'::jsonb)) order by entry.ordinal),'[]'::jsonb)
    into v_orders
    from jsonb_array_elements(v_state->'orders') with ordinality as entry(order_data,ordinal);

  return jsonb_set(v_state,'{orders}',v_orders);
end;
$$;

revoke all on function public.watch_pizza_history(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.watch_pizza_history(text,text,jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
