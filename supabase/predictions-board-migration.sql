-- Run after predictions-migration.sql. Existing ballots are used in place.
begin;

create or replace function public.predictions_board(p_code text,p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_season constant smallint := 19;
  v_person_id bigint;
  v_cast jsonb;
  v_ballots jsonb;
  v_ranking jsonb;
  v_guesses jsonb;
begin
  perform public.watch_api(p_code,'authorize');

  select coalesce(jsonb_agg(jsonb_build_object('id',queen_id,'name',name) order by name),'[]'::jsonb)
    into v_cast from watch_private.drag_cast where season=v_season;

  if p_action='save' then
    select position into v_person_id from watch_private.people where name=p_payload->>'name';
    if v_person_id is null then raise exception 'Choose a name on the group roster'; end if;

    v_ranking := p_payload->'ranking';
    v_guesses := p_payload->'guesses';
    if jsonb_typeof(v_ranking) is distinct from 'array' then raise exception 'Invalid ranking'; end if;
    if jsonb_array_length(v_ranking) <> jsonb_array_length(v_cast)
      or exists(
        select 1 from jsonb_array_elements(v_ranking) picked(id)
        where picked.id <> 'null'::jsonb
          and not exists(select 1 from watch_private.drag_cast c where c.season=v_season and to_jsonb(c.queen_id)=picked.id)
      )
      or exists(
        select id from jsonb_array_elements(v_ranking) picked(id)
        where id <> 'null'::jsonb group by id having count(*) > 1
      )
    then raise exception 'Choose a different rank for each queen'; end if;

    if jsonb_typeof(v_guesses) is distinct from 'object' then raise exception 'Invalid guesses'; end if;
    if exists(
      select 1 from jsonb_each(v_guesses) guess(id,answer)
      where jsonb_typeof(guess.answer)<>'boolean'
        or not exists(select 1 from watch_private.drag_cast c where c.season=v_season and c.queen_id=guess.id)
    ) then raise exception 'Guess for Season 19 queens only'; end if;

    insert into watch_private.drag_ballots(season,person_id,ranking,guesses)
      values(v_season,v_person_id,v_ranking,v_guesses)
      on conflict (season,person_id) do update set ranking=excluded.ranking,guesses=excluded.guesses;
  elsif p_action is distinct from 'list' then
    raise exception 'Unknown predictions action';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('name',p.name,'ranking',b.ranking,'guesses',b.guesses)
    order by p.position),'[]'::jsonb)
    into v_ballots
    from watch_private.drag_ballots b join watch_private.people p on p.position=b.person_id
    where b.season=v_season;

  return jsonb_build_object('season',v_season,'cast',v_cast,'people',public.watch_people(),'ballots',v_ballots);
end;
$$;

revoke all on function public.predictions_board(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.predictions_board(text,text,jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
