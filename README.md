# Personal Workout

A mobile-first tracker for the **Bigger Leaner Stronger 5-day routine** — six
phases, four training weeks each, a deload week between phases. It suggests the
weight and reps for every set, lets you adjust them with a thumb-sized stepper,
and records what you actually lifted.

## What it does

**Follows the program.** All six phases and the deload block are transcribed
from the routine PDF into `src/data/program.ts`. The app knows where you are
(phase, week, workout) and shows the right session next. Weeks 1–4 are training
weeks of five workouts; week 5 is the three-workout deload.

**Suggests, then remembers.** Every set arrives pre-filled:

- The first time you do a lift, it suggests the bottom of the program's rep
  range and leaves the weight for you to set.
- Whatever you enter carries forward — to the rest of that exercise's sets, and
  to the next time the lift comes round.
- Hit the top of the rep range (6 on a 4–6 lift, 8 on a 6–8 lift) and the next
  set steps the weight up and resets the rep target to the bottom of the range.
  That double progression is the engine of the program.
- Deload sets come out at two sets of three with your last hard-set weight, and
  deliberately do **not** feed back into the progression.

**Records the real numbers.** Each set stores the weight and reps actually
performed, not just the target, along with the timestamp. History shows every
session with its date, duration, sets and total volume; Progress charts the
trend of your best set per exercise.

**Three things that save time on the floor.** Each hard set shows what you did
last time under its set number, so the suggestion has context. Barbell
exercises show the plates to load per side for the set you are about to do —
warm-ups included, which is where the arithmetic is most annoying — and say so
when your plates cannot make the number exactly. And any exercise can be
swapped for another when the machine is taken; the swap sticks to that slot in
that workout, brings its own history and suggestions, and is undone by swapping
back.

**Built for a gym floor.** Warm-up ramp (50/50/70/90% of the working weight),
rest timer that starts on its own when you tick a set off, screen wake-lock, and
a layout where the only things you tap mid-set are big −/+ buttons and a
checkmark. It works offline and installs to your home screen.

## Stack, and why

| Piece | Choice | Reasoning |
| --- | --- | --- |
| UI | React 18 + TypeScript + Vite | Fast build, no framework overhead for a 4-screen app. |
| Routing | React Router | — |
| Styling | Hand-rolled CSS with design tokens | ~4 kB gzipped, full control of the mobile layout, light and dark themes from one set of variables. |
| Data | Supabase (Postgres + Auth + RLS) | Row-level security means the browser can talk to Postgres directly. |
| Hosting | Netlify (static) | See below. |

**On Vercel vs Netlify:** you mentioned both. Because Supabase *is* the backend
— it serves auth and a REST API over Postgres, with row-level security doing the
authorization — there is no separate Node server to host. That makes this a pure
static SPA, which Netlify serves on its own. Nothing here needs Vercel, and
running the frontend on one host and a backend on another would only add a
deploy to keep in sync. If something later genuinely needs a server-side secret
(a Stripe webhook, a third-party API key), Netlify Functions covers it without
moving hosts.

**Local-first, cloud-second.** The app reads and writes `localStorage` as its
source of truth and pushes to Supabase in the background, retrying when the
connection returns. Gym basements have no signal; a tracker that stalls
mid-workout is worse than useless. Supabase is optional — with no credentials
configured, everything works on-device.

## Running it

```bash
npm install
npm run dev
```

That is enough to use the app: with no Supabase credentials it runs entirely on
your device.

To enable sync across devices:

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New query**, paste `supabase/schema.sql`, run it.
3. Copy `.env.example` to `.env` and fill in the URL and anon key from
   **Project Settings → API**.
4. Put a **6-digit code** in the sign-in email — see below. This step is not
   optional if you use the app from an iOS home screen.
5. Optionally, send auth emails through Resend — see below.
6. Restart the dev server, then sign in from the Settings tab.

The anon key is meant to be public; every table is locked to `auth.uid()` by the
row-level security policies in the schema.

### Sign in with a code, not just a link

In Supabase, open **Authentication → Emails → Magic Link** and make sure the
template includes `{{ .Token }}`:

```html
<h2>Sign in to Workout</h2>
<p>Your code:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px">{{ .Token }}</p>
<p>Or <a href="{{ .ConfirmationURL }}">tap here to sign in</a> — browser only.</p>
```

Keeping both means desktop users can click the link and the app can offer code
entry. **The code is what makes the installed app usable:** on iOS a
home-screen PWA runs in its own storage container, and a link tapped in Mail
always opens the browser — so a magic link signs you into Safari and leaves the
installed app logged out, with no supported way to pass the session across.
Typing the code keeps the whole exchange inside the app.

### Sending auth email through Resend

Supabase's built-in mailer is for testing only: it has a tight hourly limit and
mail often lands in spam. To send through [Resend](https://resend.com) instead,
first verify a sending domain in Resend, then either:

- **Use the integration:** in Resend, open **Integrations → Supabase**, connect
  your account and pick this project. It fills in the settings below for you.
- **Or configure it by hand:** in Supabase, open **Authentication → Emails →
  SMTP Settings** and enable custom SMTP:

  | Field | Value |
  | --- | --- |
  | Sender email | An address on your verified domain, e.g. `no-reply@yourdomain.com` |
  | Sender name | e.g. `Workout` |
  | Host | `smtp.resend.com` |
  | Port | `465` (or `587`) |
  | Username | `resend` |
  | Password | A Resend API key (`re_…`); "Sending access" is enough |

No code changes are needed. `signInWithOtp` and `verifyOtp` work as before.

Afterwards:

- Custom SMTP starts with a low email rate limit. Raise it under
  **Authentication → Rate Limits** if codes stop arriving.
- The templates are unchanged, but keep `{{ .Token }}` in both **Magic Link**
  and **Confirm signup**. A first-time sign-in sends the signup email, and the
  app falls back to verifying it as a `signup` code.
- To test, sign in from the app and check **Emails** in the Resend dashboard. If
  nothing shows up, **Logs → Auth** in Supabase shows SMTP errors. These are
  usually a sender address outside the verified domain or a bad API key.

## Deploying to Netlify

1. Connect the repository. `netlify.toml` sets the build command (`npm run
   build`), the publish directory (`dist`) and the SPA redirect.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Site
   configuration → Environment variables** if you want sync.
3. In Supabase, add your Netlify URL to **Authentication → URL Configuration →
   Redirect URLs**, or the magic link will bounce back to localhost.

## Layout

```
src/
├── data/          program.ts (the six phases), exercises.ts, types.ts
├── lib/           progression.ts (suggestions, warm-ups, phase advance)
│                  units.ts, format.ts, localStore.ts, remote.ts, supabase.ts
├── state/         StoreContext.tsx (data + sync), useRestTimer.ts
├── components/    Stepper, SetRow, RestBar, Sheet, Sparkline, BottomNav, Icons
├── screens/       Today, Session, History, SessionDetail, Progress, Settings
└── styles/        global.css (tokens + components)
supabase/schema.sql
```

The interesting file is `src/lib/progression.ts` — it holds the whole
suggestion engine and the phase/week arithmetic, with no React in it.

## Ideas for later

Roughly in order of what would pay off most:

- **Rep-quality tracking (RIR).** One tap per hard set; makes the auto-progression
  a lot smarter than "did you hit 6".
- **Body weight and measurements** alongside lift progress.
- **Rest-timer notifications** via the service worker, so it buzzes with the app
  backgrounded.
- **Apple Health / Google Fit export.**
- **Repeat last week's numbers** on deload weeks, where the suggestions matter
  least and the tapping is pure busywork.

## Credit

The routine is the Bigger Leaner Stronger 5-day program by Michael Matthews,
distributed by [Legion Athletics](https://legionathletics.com). This app only
tracks it.
