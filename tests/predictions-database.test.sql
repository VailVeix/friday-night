-- Disposable database with schema, admin, and both prediction migrations applied.
begin;
set local role anon;
do $$
declare
  code text := 'friday-night-test-code-only';
  response jsonb;
  valid_ranking jsonb;
  queen text;
begin
  begin
    perform public.predictions_api('wrong-group-code','list');
    raise exception 'Wrong code accepted';
  exception when others then if sqlerrm <> 'Invalid group code' then raise; end if; end;

  response := public.predictions_api(code,'list');
  if jsonb_array_length(response->'cast') <> 14 then raise exception 'Expected 14 queens'; end if;
  select jsonb_agg(item->'id' order by ordinal) into valid_ranking
    from jsonb_array_elements(response->'cast') with ordinality as cast_rows(item,ordinal);
  queen := valid_ranking->>0;

  begin
    perform public.predictions_api(code,'rank',jsonb_build_object(
      'name','Alex','ranking',jsonb_set(valid_ranking,'{1}',valid_ranking->0)
    ));
    raise exception 'Duplicate rank accepted';
  exception when others then if sqlerrm <> 'Rank every queen exactly once' then raise; end if; end;
  begin
    perform public.predictions_api(code,'rank',jsonb_build_object('name','Unknown','ranking',valid_ranking));
    raise exception 'Unknown name accepted';
  exception when others then if sqlerrm <> 'Choose a name on the group roster' then raise; end if; end;
  begin
    perform public.predictions_api(code,'guess','{"name":"Alex","guesses":{"fake-queen":true}}');
    raise exception 'Unknown queen accepted';
  exception when others then if sqlerrm <> 'Guess for Season 19 queens only' then raise; end if; end;
  begin
    perform public.predictions_api(code,'guess',jsonb_build_object('name','Alex','guesses',jsonb_build_object(queen,'false')));
    raise exception 'Non-boolean guess accepted';
  exception when others then if sqlerrm <> 'Guess for Season 19 queens only' then raise; end if; end;
  begin
    perform 1 from watch_private.drag_ballots;
    raise exception 'Direct ballot access allowed';
  exception when insufficient_privilege then null; end;

  perform public.predictions_api(code,'rank',jsonb_build_object('name','Alex','ranking',valid_ranking));
  perform public.predictions_api(code,'guess',jsonb_build_object('name','Alex','guesses',jsonb_build_object(queen,false)));
  response := public.predictions_api(code,'ballot','{"name":"Alex"}');
  if response is distinct from jsonb_build_object('ranking',valid_ranking,'guesses',jsonb_build_object(queen,false))
    then raise exception 'Ballot was not saved'; end if;
  perform public.predictions_api(code,'rank',jsonb_build_object('name','Alex','ranking',valid_ranking));
  if public.predictions_api(code,'ballot','{"name":"Alex"}') is distinct from response
    then raise exception 'Saving ranking reset guesses'; end if;
  if public.predictions_api(code,'ballot','{"name":"Michelle"}') is distinct from '{"ranking":[],"guesses":{}}'::jsonb
    then raise exception 'Ballot leaked between members'; end if;

  begin
    perform public.predictions_board('wrong-group-code','list');
    raise exception 'Group ballots accepted a wrong code';
  exception when others then if sqlerrm <> 'Invalid group code' then raise; end if; end;

  if public.predictions_board(code,'list')->'ballots' is distinct from jsonb_build_array(response || '{"name":"Alex"}'::jsonb)
    then raise exception 'Board did not include the ballot saved through the old API'; end if;

  begin
    perform public.predictions_board(code,'save',jsonb_build_object(
      'name','Alex','ranking',jsonb_set(valid_ranking,'{1}',valid_ranking->0),'guesses','{}'::jsonb
    ));
    raise exception 'Board accepted a duplicate rank';
  exception when others then if sqlerrm <> 'Choose a different rank for each queen' then raise; end if; end;

  if public.predictions_api(code,'ballot','{"name":"Alex"}') is distinct from response
    then raise exception 'Rejected board save changed the ballot'; end if;

  valid_ranking := jsonb_set(valid_ranking,'{1}','null'::jsonb);
  response := public.predictions_board(code,'save',jsonb_build_object(
    'name','Michelle','ranking',valid_ranking,'guesses',jsonb_build_object(queen,true)
  ));
  if response->'ballots'->1 is distinct from jsonb_build_object(
    'name','Michelle','ranking',valid_ranking,'guesses',jsonb_build_object(queen,true)
  ) then raise exception 'Board did not return both parts of the saved ballot'; end if;
end;
$$;
rollback;
