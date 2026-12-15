begin;
-- Accept the new unknown-time default while preserving existing confirmed noon records.
create or replace function public.valid_us_astro_map_birth_details(p_details jsonb) returns boolean
language plpgsql stable set search_path=pg_catalog as $$
declare birthday date; full_name text;
begin
 if p_details is null or jsonb_typeof(p_details)<>'object' or not(p_details ?& array['birthPlace','birthDate','birthTime','unknownTime']) then return false; end if;
 full_name:=btrim(p_details->>'fullName');
 if not(p_details ? 'fullName') or jsonb_typeof(p_details->'fullName')<>'string' or length(full_name) not between 2 and 120 or full_name ~ '[[:cntrl:]<>]' then return false;end if;
 if jsonb_typeof(p_details->'birthPlace')<>'string' or length(p_details->>'birthPlace') not between 3 and 240 or (p_details->>'birthPlace') ~ '[[:cntrl:]<>]' then return false;end if;
 if jsonb_typeof(p_details->'birthDate')<>'string' or (p_details->>'birthDate') !~ '^\d{4}-\d{2}-\d{2}$' then return false;end if;
 birthday:=(p_details->>'birthDate')::date;
 if to_char(birthday,'YYYY-MM-DD')<>p_details->>'birthDate' or birthday<'1900-01-01'::date or birthday>(current_date-interval '18 years')::date then return false;end if;
 if jsonb_typeof(p_details->'unknownTime')<>'boolean' or jsonb_typeof(p_details->'birthTime')<>'string' then return false;end if;
 if (p_details->>'birthTime') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then return false;end if;
 if (p_details->>'unknownTime')::boolean and p_details->>'birthTime' not in ('00:30','12:00') then return false;end if;
 return true;
exception when others then return false;
end $$;

notify pgrst,'reload schema';
commit;
