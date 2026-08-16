# Money View

A self-hosted personal finance dashboard. Connect your bank, credit card, and
brokerage accounts through [Plaid](https://plaid.com), and get a single view
of net worth, spending, budgets, investments, and real estate — backed by
your own [Supabase](https://supabase.com) project.

This is a template: clone it, connect your own Plaid and Supabase projects,
and it's yours. There's no multi-tenant SaaS layer — it's built for one
household to run for itself.

## Features

- **Dashboard** — net worth (accounts + manually tracked real estate),
  monthly income/expenses, spending by category, and a cash-flow Sankey
  diagram.
- **Bank & brokerage sync** — connect accounts via Plaid Hosted Link;
  transactions, balances, investment holdings, and credit card liabilities
  sync automatically.
- **Explorer** — every transaction, filterable by date range, account,
  category, amount, and text search, with grouping by category, merchant,
  month, account, or household member.
- **Budgets** — set a monthly limit per spending category and track actual
  spend against it.
- **Investments** — holdings, allocation by asset type, and unrealized
  gain/loss across all connected brokerage accounts.
- **Real estate** — manually track properties and mortgage balances, with
  an optional one-click value estimate via the RentCast AVM API.
- **Reports** — automatic recurring-charge/subscription detection, and CSV
  export of any filtered transaction set.
- **Household support** — attribute transactions to individual household
  members and filter/report per person.

## Tech stack

- [Next.js 14](https://nextjs.org) (App Router) + [React 18](https://react.dev) + [TypeScript](https://www.typescriptlang.org)
- [Tailwind CSS v4](https://tailwindcss.com) for styling
- [Supabase](https://supabase.com) — Postgres database, Auth, and a Deno
  Edge Function for the scheduled sync job
- [Plaid](https://plaid.com) — bank/brokerage linking (Transactions,
  Investments, Liabilities products) via Hosted Link
- [Recharts](https://recharts.org) for charts
- [RentCast](https://developers.rentcast.io) (optional) for automated
  property value estimates

## Prerequisites

- Node.js 18+ and npm
- A [Supabase](https://supabase.com) account and project (free tier works)
- A [Plaid](https://dashboard.plaid.com/signup) developer account (the free
  Sandbox environment is enough to try this out — no real bank credentials
  needed)
- Optionally, a [RentCast](https://developers.rentcast.io) API key, if you
  want automated property value estimates instead of entering them manually

## Getting started

### 1. Clone and install

```bash
git clone <this-repo-url>
cd money-view
npm install
```

### 2. Set up Supabase

1. Create a new project at [supabase.com](https://supabase.com).
2. Open the SQL Editor and run the contents of [`supabase/schema.sql`](supabase/schema.sql).
   This creates a dedicated `money_view` schema with every table the app
   needs, plus row-level security policies.
3. Go to **Project Settings → Data API → Exposed schemas** and add
   `money_view` to the list, so the API can see it.
4. Under **Authentication → Providers**, email/password sign-in is enabled
   by default — that's all this app uses.
5. Copy your **Project URL**, **anon public key**, and **service_role key**
   from **Project Settings → API**.

### 3. Set up Plaid

1. Sign up at [dashboard.plaid.com](https://dashboard.plaid.com) and grab
   your **Client ID** and **Sandbox secret** from **Team Settings → Keys**.
2. Under Hosted Link settings, add your redirect URI — for local dev this
   is `http://localhost:3000`. This must exactly match `NEXT_PUBLIC_SITE_URL`
   in your `.env.local`.
3. If you want linking to complete automatically (rather than relying on
   the app's polling fallback), configure a webhook URL pointing at
   `<your-site-url>/api/plaid-webhook`. Plaid Sandbox can reach `localhost`
   via a tunnel (e.g. [ngrok](https://ngrok.com)) if you want to test this
   locally.

### 4. Configure environment variables

```bash
cp .env.example .env.local
```

Fill in the values from steps 2 and 3. See [Environment Variables](#environment-variables)
below for what each one does.

### 5. Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), sign up with an email
and password, and go to **Connect** to link a Plaid Sandbox account (use
Plaid's test credentials — username `user_good`, password `pass_good` —
against any Sandbox institution).

### 6. (Optional) Automate syncing

Transactions, balances, and holdings only update when something calls the
`plaid-sync` Edge Function in [`supabase/functions/plaid-sync`](supabase/functions/plaid-sync).
To run it on a schedule:

1. Install the [Supabase CLI](https://supabase.com/docs/guides/cli) and log in.
2. Deploy the function: `supabase functions deploy plaid-sync --no-verify-jwt`
3. Set its secrets (these are separate from your `.env.local` — the function
   runs on Supabase's infrastructure, not in Next.js):

   ```bash
   supabase secrets set \
     PLAID_CLIENT_ID=... \
     PLAID_SECRET=... \
     PLAID_ENV=sandbox \
     SB_SERVICE_ROLE_KEY=... \
     CRON_SECRET=$(openssl rand -hex 32)
   ```

   (`SUPABASE_URL` is injected automatically by the Edge Runtime — you
   don't set it yourself. `SB_SERVICE_ROLE_KEY` is deliberately not named
   `SUPABASE_SERVICE_ROLE_KEY`, since Supabase reserves the `SUPABASE_`
   prefix for its own injected secrets.)

4. Schedule it (e.g. with [Supabase Cron](https://supabase.com/docs/guides/functions/schedule-functions))
   to call the function's URL periodically with an `x-cron-secret` header
   matching `CRON_SECRET`.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Your Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase anon/public API key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key. Server-only, used by the Plaid webhook route. |
| `NEXT_PUBLIC_SITE_URL` | Yes | Public base URL of this app; must match your Plaid Hosted Link redirect URI. |
| `PLAID_CLIENT_ID` | Yes | Plaid client ID. |
| `PLAID_SECRET` | Yes | Plaid secret for the environment set in `PLAID_ENV`. |
| `PLAID_ENV` | No (default `sandbox`) | `sandbox`, `development`, or `production`. |
| `RENTCAST_API_KEY` | No | Enables automated property value estimates. Without it, track property values manually. |

## Deploying

The app itself is a standard Next.js app and deploys to
[Vercel](https://vercel.com) (or any Next.js host) — set the same
environment variables from `.env.example` in your hosting provider's
dashboard, and update `NEXT_PUBLIC_SITE_URL` and your Plaid Hosted Link
redirect URI to match your production domain. The `plaid-sync` Edge
Function deploys separately to Supabase (see step 6 above).

## License

MIT — see [LICENSE](LICENSE).
