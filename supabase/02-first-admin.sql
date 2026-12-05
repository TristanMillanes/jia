-- Create and confirm this user in Supabase Auth before running.
-- Replace both values before running in the SQL Editor.
do $$
declare
  officer_email text := 'REPLACE_WITH_OFFICER_EMAIL';
  officer_name text := 'REPLACE_WITH_DISPLAY_NAME';
  officer_id uuid;
begin
  if officer_email = 'REPLACE_WITH_OFFICER_EMAIL' or officer_name = 'REPLACE_WITH_DISPLAY_NAME' then
    raise exception 'Enter the actual officer email and display name first.';
  end if;
  select id into officer_id from auth.users
  where lower(email) = lower(btrim(officer_email)) and email_confirmed_at is not null;
  if officer_id is null then
    raise exception 'A confirmed Supabase Auth user with that email is required.';
  end if;
  insert into public.yapac_officers (user_id, display_name)
  values (officer_id, btrim(officer_name))
  on conflict (user_id) do update set display_name = excluded.display_name;
end;
$$;
