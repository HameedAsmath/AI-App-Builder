# Adding roles (admin, etc.)

Requires login (auth.md) to be done first. If it isn't, call setup_auth first.

## Rules

- Roles live in a SEPARATE table `user_roles`. Never put a role column on profiles or any table users can edit.
- Never make "the first user" an admin, and never let the browser insert roles for itself.
- Always check roles in RLS with `public.has_role(auth.uid(), '<role>')`. UI checks are only for showing/hiding.
- Use only the roles the user asked for. Default: 'admin' and 'user'.

## 1. Database (run_sql_migration, name: add_roles)

```sql
create type public.app_role as enum ('admin', 'user');   -- add the app's roles here, e.g. 'teacher', 'student'

create table public.user_roles (
  user_id uuid not null references auth.users on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
alter table public.user_roles enable row level security;

-- security definer = no RLS recursion when used inside policies
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create policy "read own roles, admins read all" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "admins manage roles" on public.user_roles for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create policy "admins read all profiles" on public.profiles for select to authenticated
  using (public.has_role(auth.uid(), 'admin'));
```

App tables where admins see everything — add (keep the owner policy):

```sql
create policy "admins manage all todos" on public.todos for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
```

## 2. The first admin

Ask the user which email should be admin (they must have signed up first), then run_sql_migration (name: grant_admin):

```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where email = 'person@example.com'
on conflict do nothing;
```

## 3. Hook — hooks/use-roles.ts

```ts
"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/auth-provider";

export function useRoles() {
  const { user } = useAuth();
  const [loaded, setLoaded] = useState<{
    userId: string;
    roles: string[];
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .then(({ data }) => {
        if (active)
          setLoaded({
            userId: user.id,
            roles: (data ?? []).map((r) => r.role as string),
          });
      });
    return () => {
      active = false;
    };
  }, [user]);

  const roles = !user ? [] : loaded?.userId === user.id ? loaded.roles : null;
  return {
    roles,
    loading: roles === null,
    isAdmin: roles?.includes("admin") ?? false,
  };
}
```

## 4. Admin page — app/admin/page.tsx

- Wrap in RequireAuth. If `!loading && !isAdmin`, show "You don't have access" (no data).
- List users from `profiles` (email, created_at) with their roles from `user_roles`.
- Grant/remove roles by inserting/deleting rows in `user_roles` (RLS only allows admins).
- Don't let an admin remove their own admin role (avoid locking everyone out).
- Show an "Admin" link in the header only when isAdmin.

## 5. Finish

Tell the user which email is admin, and to test with two accounts in a new tab (**Open ↗**).
