-- Run after schema.sql and admin-migration.sql.
begin;

create table if not exists watch_private.drag_cast (
  season smallint not null,
  queen_id text not null,
  name text not null,
  primary key (season,queen_id)
);
alter table watch_private.drag_cast enable row level security;
revoke all on watch_private.drag_cast from public, anon, authenticated;

-- MTV's December 3, 2026 Season 19 cast announcement.
insert into watch_private.drag_cast(season,queen_id,name) values
  (19,'aggy-dune','Aggy Dune'),
  (19,'apple-aday','Apple Aday'),
  (19,'bea-effay','Bea Effay'),
  (19,'eda-mame','Eda Mame'),
  (19,'fabi','Fabi'),
  (19,'julie-j','Julie J'),
  (19,'lisa-jalopy','Lisa Jalopy'),
  (19,'orusha-san-miguel','Orusha San Miguel'),
  (19,'queen-onya','Queen Onya'),
  (19,'safari-kelli','Safari Kelli'),
  (19,'tammy-fay-carrington','Tammy Fay Carrington'),
  (19,'the-girl-named-jack','The Girl Named Jack'),
  (19,'trudy-tective','Trudy Tective'),
  (19,'vanity-unfair','Vanity Unfair')
on conflict (season,queen_id) do update set name=excluded.name;

create table if not exists watch_private.drag_ballots (
  season smallint not null,
  person_id bigint not null references watch_private.people(position) on delete cascade,
  ranking jsonb not null default '[]'::jsonb,
  guesses jsonb not null default '{}'::jsonb,
  primary key (season,person_id)
);
alter table watch_private.drag_ballots enable row level security;
revoke all on watch_private.drag_ballots from public, anon, authenticated;

create or replace function public.predictions_api(p_code text,p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_season constant smallint := 19;
  v_person_id bigint;
  v_cast jsonb;
  v_ranking jsonb;
  v_guesses jsonb;
begin
  perform public.watch_api(p_code,'authorize');

  if p_action='list' then
    select coalesce(jsonb_agg(jsonb_build_object('id',queen_id,'name',name) order by name),'[]'::jsonb)
      into v_cast from watch_private.drag_cast where season=v_season;
    return jsonb_build_object('season',v_season,'cast',v_cast,'people',public.watch_people());
  end if;

  select position into v_person_id from watch_private.people where name=p_payload->>'name';
  if v_person_id is null then raise exception 'Choose a name on the group roster'; end if;

  if p_action='ballot' then
    select ranking,guesses into v_ranking,v_guesses
      from watch_private.drag_ballots where season=v_season and person_id=v_person_id;
    return jsonb_build_object('ranking',coalesce(v_ranking,'[]'::jsonb),'guesses',coalesce(v_guesses,'{}'::jsonb));
  elsif p_action='rank' then
    v_ranking := p_payload->'ranking';
    if jsonb_typeof(v_ranking) is distinct from 'array' then raise exception 'Invalid ranking'; end if;
    if jsonb_array_length(v_ranking) <> (select count(*) from watch_private.drag_cast where season=v_season)
      or exists(
        select 1 from jsonb_array_elements(v_ranking) as picked(id)
        where not exists(select 1 from watch_private.drag_cast c where c.season=v_season and to_jsonb(c.queen_id)=picked.id)
      )
      or (select count(distinct id) from jsonb_array_elements(v_ranking) as picked(id)) <> jsonb_array_length(v_ranking)
    then raise exception 'Rank every queen exactly once'; end if;

    insert into watch_private.drag_ballots(season,person_id,ranking) values(v_season,v_person_id,v_ranking)
      on conflict (season,person_id) do update set ranking=excluded.ranking;
  elsif p_action='guess' then
    v_guesses := p_payload->'guesses';
    if jsonb_typeof(v_guesses) is distinct from 'object' then raise exception 'Invalid guesses'; end if;
    if exists(
      select 1 from jsonb_each(v_guesses) as guess(id,answer)
      where jsonb_typeof(guess.answer)<>'boolean'
        or not exists(select 1 from watch_private.drag_cast c where c.season=v_season and c.queen_id=guess.id)
    ) then raise exception 'Guess for Season 19 queens only'; end if;

    insert into watch_private.drag_ballots(season,person_id,guesses) values(v_season,v_person_id,v_guesses)
      on conflict (season,person_id) do update set guesses=excluded.guesses;
  else
    raise exception 'Unknown predictions action';
  end if;

  return 'true'::jsonb;
end;
$$;

revoke all on function public.predictions_api(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.predictions_api(text,text,jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
