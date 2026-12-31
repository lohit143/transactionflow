-- A verified session can check only its own password status.
create function public.my_password_is_set()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(u.encrypted_password, '') <> ''
    -- Supabase can generate a temporary password when creating a magic-link user.
    -- This metadata controls the prompt only. It never grants access.
    and (u.raw_user_meta_data ->> 'tf_password_pending') is distinct from 'true'
  from auth.users as u
  where u.id = auth.uid() and u.email_confirmed_at is not null
$$;
revoke all on function public.my_password_is_set() from public, anon;
grant execute on function public.my_password_is_set() to authenticated;
