begin;

-- Keep the previous revision for templates outside a partial correction.
create or replace function public.visual_catalog_apply_release_changes(
  p_release_id uuid,
  p_actor_email text,
  p_action text
)
returns setof public.visual_catalog_releases
language plpgsql
security definer
set search_path = public
as $$
declare
  target_release public.visual_catalog_releases%rowtype;
  active_release public.visual_catalog_releases%rowtype;
  previous_release_id uuid;
  next_definition_ids jsonb := '[]'::jsonb;
  changed_count integer;
  found_changed_count integer;
  activated_at timestamptz := now();
begin
  if p_action not in ('published', 'restored') then
    raise exception 'Accion de release visual no valida.';
  end if;

  if nullif(trim(p_actor_email), '') is null then
    raise exception 'El actor de la release visual es obligatorio.';
  end if;

  insert into public.visual_catalog_release_state (id, active_release_id, updated_at)
  values ('production', null, activated_at)
  on conflict (id) do nothing;

  select active_release_id into previous_release_id
    from public.visual_catalog_release_state
    where id = 'production'
    for update;

  select * into target_release
    from public.visual_catalog_releases
    where id = p_release_id
    for update;

  if not found then
    raise exception 'La release visual no existe.';
  end if;

  if p_action = 'published' and target_release.status <> 'approved' then
    raise exception 'La release debe estar aprobada antes de publicarse.';
  end if;

  if p_action = 'restored' and target_release.status = 'active'
     and previous_release_id = p_release_id then
    return next target_release;
    return;
  end if;

  if p_action = 'restored' and target_release.status <> 'retired' then
    raise exception 'Solo una release retirada se puede restaurar.';
  end if;

  select * into active_release
    from public.visual_catalog_releases
    where id = previous_release_id;

  select jsonb_array_length(target_release.changed_definition_ids)
    into changed_count;
  select count(*) into found_changed_count
    from jsonb_array_elements_text(target_release.changed_definition_ids) changed(id)
    join public.visual_definition_versions definition on definition.id = changed.id::uuid;

  if changed_count <> found_changed_count then
    raise exception 'La release contiene componentes visuales que ya no existen.';
  end if;

  with changed as (
    select definition.id, definition.series_id, changed.ordinality,
      public.visual_catalog_definition_target_key(definition.id) as target_key
    from jsonb_array_elements_text(target_release.changed_definition_ids)
      with ordinality changed(id, ordinality)
    join public.visual_definition_versions definition on definition.id = changed.id::uuid
  ), active_ids as (
    select active_id.id::uuid as id, definition.series_id, active_id.ordinality,
      public.visual_catalog_definition_target_key(active_id.id::uuid) as target_key
    from jsonb_array_elements_text(coalesce(active_release.definition_ids, '[]'::jsonb))
      with ordinality active_id(id, ordinality)
    left join public.visual_definition_versions definition on definition.id = active_id.id::uuid
  ), retained as (
    select previous.id, previous.ordinality
    from active_ids previous
    where not exists (
      select 1 from changed
      where changed.series_id = previous.series_id
        and (changed.target_key - 'productTemplateIds') <> (previous.target_key - 'productTemplateIds')
    )
      and (
        previous.target_key is null
        or exists (
          select 1
          from jsonb_array_elements(previous.target_key->'productTemplateIds') template(id)
          where not exists (
            select 1
            from changed
            where (changed.target_key - 'productTemplateIds') = (previous.target_key - 'productTemplateIds')
              and changed.target_key->'productTemplateIds' @> jsonb_build_array(template.id)
          )
        )
      )
  )
  select coalesce((
    select jsonb_agg(to_jsonb(retained.id) order by retained.ordinality)
    from retained
  ), '[]'::jsonb) || coalesce((
    select jsonb_agg(to_jsonb(changed.id) order by changed.ordinality)
    from changed
  ), '[]'::jsonb)
  into next_definition_ids;

  if previous_release_id is not null and previous_release_id <> p_release_id then
    update public.visual_catalog_releases
      set status = 'retired', updated_at = activated_at
      where id = previous_release_id;
  end if;

  update public.visual_catalog_releases
    set definition_ids = next_definition_ids,
        baseline_definition_ids = coalesce(active_release.definition_ids, '[]'::jsonb),
        base_release_id = previous_release_id,
        status = 'active',
        published_by = p_actor_email,
        published_at = coalesce(published_at, activated_at),
        updated_at = activated_at
    where id = p_release_id
    returning * into target_release;

  update public.visual_catalog_release_state
    set active_release_id = p_release_id, updated_at = activated_at
    where id = 'production';

  insert into public.visual_catalog_release_audit (
    id, release_id, action, actor_email, created_at, details
  ) values (
    gen_random_uuid(), p_release_id, p_action, p_actor_email, activated_at,
    jsonb_build_object(
      'previousReleaseId', previous_release_id,
      'changedDefinitionIds', target_release.changed_definition_ids,
      'definitionIds', next_definition_ids
    )
  );

  return next target_release;
end;
$$;

revoke all on function public.visual_catalog_definition_target_key(uuid)
  from public, anon, authenticated;
revoke all on function public.visual_catalog_apply_release_changes(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.visual_catalog_apply_release_changes(uuid, text, text)
  to service_role;

-- The separate RPC lets the API detect whether scoped publishing is installed.
create or replace function public.visual_catalog_apply_scoped_release_changes(
  p_release_id uuid,
  p_actor_email text,
  p_action text
)
returns setof public.visual_catalog_releases
language sql
set search_path = public
as $$
  select * from public.visual_catalog_apply_release_changes(
    p_release_id, p_actor_email, p_action
  );
$$;

revoke all on function public.visual_catalog_apply_scoped_release_changes(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.visual_catalog_apply_scoped_release_changes(uuid, text, text)
  to service_role;

commit;
