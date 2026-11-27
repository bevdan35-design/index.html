# Quire online accounts: setup

This branch adds an optional online account to Quire:

- **Login** with an email link or 6-digit code (no password)
- **Saved invoices** in a private database, with status Draft, Sent or Paid
- **Payment link** on each invoice (paste a Stripe Payment Link, or PayPal, Cash App, etc.)
- **Reminder emails** to the client when a Sent invoice is overdue

Until `assets/js/config.js` has your Supabase values, the account card stays hidden and Quire works exactly like the live site.

It uses three services. Supabase and Resend are free to start. Stripe has no monthly fee.

| Service | What it does here | Free plan |
| --- | --- | --- |
| Supabase | Login, database, and the daily reminder job | 50,000 monthly users, 500 MB database. A free project pauses after a week with no visits. |
| Resend | Sends the reminder emails | 3,000 emails a month, 100 a day |
| Stripe | Lets clients pay (you paste your own Payment Link) | No monthly fee, 2.9% + 30¢ per US card payment |

GitHub Pages keeps hosting the site. Nothing else is needed.

---

## 1. Supabase (login and saved invoices)

1. Go to supabase.com and sign up. Create a new project named `quire`. Save the database password somewhere safe.
2. In the project, open **SQL Editor > New query**. Paste everything in `supabase/migrations/001_quire_accounts.sql` and tap **Run**.
3. Open **Authentication > URL Configuration**.
   - **Site URL:** your Quire address on GitHub Pages.
   - **Redirect URLs:** add the same address.
4. Open **Authentication > Emails > Magic Link**. Add this line to the email so people can type a code on their phone:
   `Your code: {{ .Token }}`
5. Open **Project Settings > API**. Copy the **Project URL** and the **anon public** key.
6. Paste both into `assets/js/config.js`:
   ```js
   window.QUIRE_CONFIG = {
     supabaseUrl: 'https://YOUR-PROJECT-REF.supabase.co',
     supabaseAnonKey: 'PASTE-ANON-KEY'
   };
   ```
   Never paste the **service_role** key into the site.

Supabase's built-in email only sends a few sign-in emails an hour. Step 2 below fixes that too.

## 2. Resend (reminder emails)

1. Go to resend.com and sign up.
2. Add and verify a domain you own (for example `blacktitaniumstudios.com`). Resend shows the DNS records to add. Without your own domain, Resend only sends to your own address.
3. Create an **API key** with sending access. Copy it.
4. Optional but recommended: in Supabase **Authentication > Emails > SMTP Settings**, turn on custom SMTP with Resend so sign-in emails come from your domain:
   - Host `smtp.resend.com`, port `465`, user `resend`, password = the API key.

## 3. Reminder job (Supabase Edge Function)

1. In Supabase open **Edge Functions > Secrets** and add:
   - `RESEND_API_KEY` = the Resend key
   - `REMINDER_FROM` = `Quire Reminders <reminders@yourdomain.com>`
   - `CRON_SECRET` = any long random text
2. Open **Edge Functions > Deploy a new function > Via editor**. Name it `send-reminders`. Paste `supabase/functions/send-reminders/index.ts`. Turn **off** "Verify JWT" (the job checks `CRON_SECRET` instead). Deploy.
3. Open **SQL Editor > New query**. Paste `supabase/migrations/002_reminder_schedule.sql`, replace `YOUR-PROJECT-REF` and `PASTE-CRON-SECRET`, and tap **Run**.

The job runs at 9 AM Pacific, Monday to Friday. For each invoice with status **Sent**, a client email and a past due date, it sends a reminder:

- up to 3 per invoice, at least 3 days apart, and only for 60 days after the due date
- up to 25 a day per Quire user and 90 a day in total, so one account can't misuse your domain
- reply-to is the Quire user's own email, so the client's answer goes to them
- marking the invoice **Paid** stops reminders

## 4. Stripe (getting paid)

1. Go to stripe.com and sign up. Stripe will ask for your bank account and ID. Those steps are yours.
2. In Stripe, create a **Payment Link** for the invoice amount.
3. In Quire, paste it into **Payment link**. It goes into the reminder email as a **Pay now** button.

Each Quire user pastes their own link, so money goes straight to them. Automatically marking invoices paid when Stripe gets the money would need Stripe Connect, which can be a later step.

## 5. Try it, then go live

1. Put your values in `config.js` on this branch only.
2. Test: sign in, save an invoice as Sent with your own email as the client and a due date in the past, then run the function once from **Edge Functions > send-reminders > Test** with header `x-cron-secret`.
3. When it works, merge this branch into `main` to make it live.
