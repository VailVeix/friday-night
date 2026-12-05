-- Run after admin-migration.sql.
begin;

create or replace function public.watch_admin_delete(p_password text,p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  removed_name text;
begin
  perform public.watch_admin(p_password,'list');
  if p_name is null or length(p_name) not between 1 and 40 then
    raise exception 'Choose a person to delete';
  end if;

  -- Drag Race ballots are removed by their roster foreign key.
  delete from watch_private.people where name=p_name returning name into removed_name;
  if found then
    delete from watch_private.votes where name=removed_name;
  end if;

  return public.watch_people();
end;
$$;

revoke all on function public.watch_admin_delete(text,text) from public, anon, authenticated;
grant execute on function public.watch_admin_delete(text,text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
