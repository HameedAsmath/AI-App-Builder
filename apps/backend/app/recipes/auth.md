# Adding login (email + password)

Login is now enabled in Supabase. Users are signed in right after sign-up (no confirmation email).

## Rules

- Use ONLY @supabase/supabase-js in client components. The session lives in localStorage.
- Do NOT use @supabase/ssr, cookies, middleware.ts or proxy.ts (the preview runs in an iframe where cookies are blocked).
- Never use or ask for the service_role key.
- Inside onAuthStateChange, never `await` other supabase calls (it can deadlock). Just set state.
- Hiding pages in the UI is convenience. Row level security (RLS) is the real protection.

## 1. Client — lib/supabase.ts

```ts
import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  { auth: { persistSession: true, autoRefreshToken: true } },
);
```

## 2. Auth context — components/auth-provider.tsx

```tsx
"use client";
import { createContext, useContext, useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

type AuthState = {
  user: User | null;
  session: Session | null;
  loading: boolean;
};
const AuthContext = createContext<AuthState>({
  user: null,
  session: null,
  loading: true,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    session: null,
    loading: true,
  });

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) =>
        setState({
          session: data.session,
          user: data.session?.user ?? null,
          loading: false,
        }),
      );
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setState({ session, user: session?.user ?? null, loading: false }),
    );
    return () => data.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
```

Wrap `{children}` in app/layout.tsx with `<AuthProvider>`.

## 3. Protected pages — components/require-auth.tsx

```tsx
"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);
  if (loading || !user)
    return <div className="p-8 text-center text-sm opacity-60">Loading…</div>;
  return <>{children}</>;
}
```

## 4. Pages

- /login and /signup (or one page with a toggle): email + password form,
  `supabase.auth.signInWithPassword({ email, password })` / `supabase.auth.signUp({ email, password })`.
  Show `error.message` on failure, a loading state on the button, then `router.push("/")`.
- Sign-out button in the header: `await supabase.auth.signOut()`. Show the user's email when signed in.
- Match the app's existing design. Polished, accessible forms with labels.

## 5. Database (one run_sql_migration, name: add_auth)

Profiles, filled automatically on sign-up (the browser can't read auth.users):

```sql
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  display_name text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "read own profile" on public.profiles for select to authenticated using (id = auth.uid());
create policy "update own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;   -- users may change only their name

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
```

Every table with per-user data gets an owner column and owner-only policies.
For an EXISTING table (example: todos), replace its old anon policies:

```sql
alter table public.todos
  add column if not exists user_id uuid default auth.uid() references auth.users on delete cascade;

do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'todos' loop
    execute format('drop policy %I on public.todos', p.policyname);
  end loop;
end $$;

create policy "owners manage their rows" on public.todos for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
```

Other common patterns (pick what the user described):

- Public read, owners write: `for select to anon, authenticated using (true)` + owner policies for insert/update/delete.
- Old rows created before login have user_id = null and become invisible. Mention this to the user.

## 6. Finish

Tell the user: login is ready, and to test sign-up and sign-in using the **Open ↗** button
above the preview (a new tab), because some browsers limit logins inside the preview.
