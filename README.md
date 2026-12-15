# Hotel Kedar Hill Enterprise Web

A web dashboard for Hotel Kedar Hill operations. It is being connected to Supabase, which provides a standard PostgreSQL database, email/password authentication, and SQL role policies.

## Database setup

1. Create a Supabase project on the Free plan and open its SQL Editor.
2. Run `supabase-schema.sql` once.
3. In Supabase Authentication, create the first admin user and each staff user.
4. Assign roles in the SQL Editor, replacing the emails:

```sql
insert into public.hkh_user_roles (user_id, role)
select id, 'admin' from auth.users where email = 'admin@example.com'
on conflict (user_id) do update set role = excluded.role;

insert into public.hkh_user_roles (user_id, role)
select id, 'staff' from auth.users where email = 'staff@example.com'
on conflict (user_id) do update set role = excluded.role;
```

5. Copy the project URL and publishable/anon key from the Supabase project's API settings into `config.js` (`HKH_SUPABASE_URL` and `HKH_SUPABASE_ANON_KEY`). The publishable key is intended for browser apps; never put a `service_role` or secret key in this file.
6. Commit `config.js` and wait for GitHub Pages to deploy. Then sign in with the email/password and role assigned above.

Keep the `private` schema out of the Data API exposed schemas; only `public` should be exposed. The first admin sign-in initializes a clean shared workspace. All later changes are written through database RPCs and recorded in `hkh_audit_log`. Staff can update inventory and events, but database rules prevent them from changing prices, room rates, delivery totals, financial totals, or deleting events.

## Free plan notes

Supabase Free includes PostgreSQL and Auth for a small start, with a 500 MB database limit. Free projects can pause after a week of inactivity and do not include automatic backups. Use a paid plan and set up backups before relying on this for hotel business records. See [Supabase pricing](https://supabase.com/pricing).

