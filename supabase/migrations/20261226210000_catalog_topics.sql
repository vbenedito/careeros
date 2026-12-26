-- Topics of a few catalog problems (#387, needed by the import of #322). DATA-19, DGN-10.
-- The server looks up a user's last accepted problems. A table read puts the slugs in the URL of a
-- GET request, which gateway logs can keep; an RPC sends them in the body of a POST. The errors never
-- repeat a value (DGN-43).
create function public.get_catalog_topics(p_slugs text[])
returns table (slug text, topic_slugs text[])
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.uid()) is null
     or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'PT401';
  end if;
  -- LEETCODE_RECENT_AC_LIMIT. Two steps: array_position refuses an array of several dimensions.
  if p_slugs is null or cardinality(p_slugs) > 20 or array_ndims(p_slugs) > 1 then
    raise exception 'INVALID_SLUGS' using errcode = '22023', detail = 'a list of at most 20 slugs expected';
  end if;
  if array_position(p_slugs, null) is not null then
    raise exception 'INVALID_SLUGS' using errcode = '22023', detail = 'null slug';
  end if;

  return query
  select c.slug, c.topic_slugs
  from public.problem_catalog c
  where c.slug = any (p_slugs);
end;
$$;

revoke all on function public.get_catalog_topics(text[]) from public, anon, service_role;
grant execute on function public.get_catalog_topics(text[]) to authenticated;

comment on function public.get_catalog_topics(text[]) is
  'Topic slugs of at most 20 catalog problems; unknown slugs return no row (DATA-19, DGN-10).';
