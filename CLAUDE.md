# Whereabouts

A personal travel-overlap planner: my trips, which friends are around (by home city
or their own trips), and plans to see them. Single user for now, synced across my
Mac and iPhone. Live at https://nadams1111.github.io/whereabouts/ (GitHub Pages).

## Working with me
- I'm new to coding and building this to learn. Explain what you're doing and why,
  in plain language, step by step. Show before/after screenshots for visual changes.
- Ask before big redesigns; small tweaks can just be done and shown.
- Never put my personal data (real friends' names, trips) into code, commits or tests.
  Use made-up names in test data.

## How it's built
Plain HTML/CSS/JavaScript, no build step, no framework.
- `index.html` – page structure. Script order matters: `vendor/supabase-2.119.0.js`,
  `config.js`, `app.js`, `sync.js`.
- `style.css` – all styling. Colours are CSS variables at the top (light + dark mode).
- `app.js` – the app: data, rendering, forms. Numbered sections in comments.
- `sync.js` – sign-in, encryption and syncing with Supabase. Does nothing if
  `config.js` is empty.
- `config.js` – Supabase project URL + publishable key (public by design).
  NEVER add a secret / service_role key or the database password.
- `vendor/` – a pinned copy of supabase-js (UMD build) so we don't depend on a CDN.

### Data (all in `app.js`)
- `trips`: `[{ id, who, city, start, end, note }]` – `who` is `"Me"` or a friend's name.
  Dates are `"YYYY-MM-DD"` strings (compared as text).
- `people`: `{ "Me": "Boston", "Kate": "Chicago" }` – name → home city.
  Friends are identified by NAME; `renameFriend()` updates trips and plans too.
- `plans`: `[{ id, who, date, part: ""|"am"|"pm", tripId }]` – a plan on one of MY trips.
  A plan whose date has passed counts as "seen". `tidyPlans()` removes duplicates and
  plans whose trip no longer exists.
- Saved in localStorage (`whereabouts-trips`, `-people`, `-plans`). Every save calls
  `notifyChange()`, which `sync.js` listens to.

### Main behaviour
- My trips: Upcoming + collapsed Past. "Who's around" table per trip:
  NAME | WHEN (`12/16–20, 1/1–5`) | PLANS. Friend counts as around if they live in the
  trip's city minus days they're travelling elsewhere, plus days they're visiting it
  (`daysTogether()`).
- Click a trip's dates to edit it (Save/Delete/Cancel, delete asks to confirm and also
  removes that trip's plans). Click a friend's name in the table to add a plan; click a
  plan to edit it.
- Friends: rows NAME | LIVES IN | LAST PLANS (latest PAST plan). Click a row for the
  contact card: edit name/home, their trips, their plans history (latest 5 + Show all).
- "+ Add trip" / "+ Add friend" links open inline forms; nothing is shown until needed.
- Settings (collapsed at the bottom): my home city, sync account / sign out, backup
  download/restore.

## Sync (Supabase)
Project: `hddqljtabklppoekentj`. One row per user in `public.whereabouts_data`
(`user_id` uuid PK, `data` jsonb, `updated_at`). The whole app state is uploaded as one
bundle, ENCRYPTED in the browser first (AES-GCM; key from the login password via PBKDF2,
salt = user id; the key is kept in localStorage as `whereabouts-key`). Supabase never
sees readable data. Changing/resetting the password makes the online copy unreadable;
the app then offers to re-upload this device's copy.

Database setup that was needed (already done – for reference / a new project):
```sql
create table public.whereabouts_data (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.whereabouts_data enable row level security;
create policy "read own"   on public.whereabouts_data for select using (auth.uid() = user_id);
create policy "insert own" on public.whereabouts_data for insert with check (auth.uid() = user_id);
create policy "update own" on public.whereabouts_data for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- New Supabase projects also need this, or you get "permission denied ... [42501]":
grant select, insert, update on public.whereabouts_data to authenticated;
```
Sign-ups are OFF in Supabase; my login was created in the dashboard (Authentication →
Users). Sync errors show in Settings → Sync ("Last problem …").

## Publishing
- Push to `main` → GitHub Pages republishes in ~1–2 minutes.
- **Bump the `?v=NN` number on every CSS/JS link in `index.html` with each change**, or
  phones/Safari keep old cached files. (Hard refresh: Shift + reload.)
- Commit author: `nadams1111 <nadams1111@users.noreply.github.com>`.

## Testing
The cloud sandbox can't reach github.io or supabase.co. Test locally with Playwright
against `file:///…/index.html`:
- Seed localStorage, reload, then click through and check the page; screenshot at Mac
  (1280px wide) and phone (iPhone 13, and iPhone SE for narrow) sizes, light and dark.
- For sync, route `vendor/supabase-*.js` and `config.js` to a fake Supabase client backed
  by a small in-memory server in the test, and simulate two devices (two browser
  contexts sharing that server), including offline and conflicting edits.

## Design preferences (from feedback so far)
- Calm and uncluttered: no on-screen instructions, grey small-caps headings, no
  decorative lines. Only pink accent left is the "Now" badge.
- Navy for buttons/links/names, black for trip dates, grey for secondary info and dates
  in tables. Short numeric dates (`12/20`) in tables; year only when >6 months away.
- Prefer "click the thing to edit it" with Save / Delete / Cancel, over extra buttons.
