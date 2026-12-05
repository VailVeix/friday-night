-- Run after the Pizza order total migration.
begin;

create or replace function public.watch_pizza_delete(p_code text,p_order_id uuid,p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.watch_api(p_code,'authorize');
  if not exists(select 1 from watch_private.people where name=p_name) then
    raise exception 'Choose a name from the group roster';
  end if;
  if p_order_id is null then raise exception 'Missing order ID'; end if;

  delete from watch_private.pizza_orders where id=p_order_id;
  return public.watch_pizza_history(p_code,'list');
end;
$$;

revoke all on function public.watch_pizza_delete(text,uuid,text) from public, anon, authenticated;
grant execute on function public.watch_pizza_delete(text,uuid,text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
