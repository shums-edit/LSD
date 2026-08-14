# Lifestyle Day — Event Ticket Registration App

Plain HTML/CSS/JS, no server, no build step, no subfolders — just 10 flat
files. Works on Netlify, GitHub Pages, or any static host: upload all 10
files exactly as they are, don't put any of them inside a folder.

## Quick test setup (do this now — 2 steps)

Your `lsd1-d9a42` project's config is already plugged into `firebase-config.js`.
`PRIMARY_CONFIG` and `BACKUP_CONFIG` currently both point to this same project —
that's intentional for now, see "Full production setup" below for when you
create the real second project.

Two things left before it'll actually work:

**1. Paste the security rules**
Firebase Console → your `lsd1-d9a42` project → Firestore Database → Rules tab →
paste in the contents of `firestore.rules` (in this folder) → **Publish**
(pasting alone doesn't apply it — Publish is a separate step).
Without this, reads/writes fail with a permissions error.

**2. Link your two existing Auth users to their admin roles**
`admin.alphaacademy@gmail.com` and `tarekfitcoach786@gmail.com` were created
directly in the Authentication tab, so they don't have a matching profile in
Firestore yet — the app needs that profile to know who's an admin.

For each of the two accounts:
- Firebase Console → Authentication → Users → copy that user's **User UID**
- Firebase Console → Firestore Database → `users` collection → **Add document** →
  Document ID: **paste the UID you copied** (not Auto-ID)
- Add exactly these two fields:
  | Field | Type | Value |
  |---|---|---|
  | `role` | string | `admin` for Tarik's account, `superadmin` for yours |
  | `enabled` | boolean | `true` |

Your `superadmin` role is what keeps you out of the Staff Management list —
only `role: "owner"` accounts show up there, so your account stays invisible
to Tarik while still having full access.

Once both documents exist, log in at `login.html` with either email and
you'll land on the right dashboard. If a signed-in account still doesn't
have a profile, `admin.html` shows an on-screen "Almost there" message with
that account's exact UID and a Copy button, so you never have to hunt for
it manually.

---

## Full production setup (do this later, once testing looks good)

### 1. Create the second Firebase project (backup)

Create **two** Firebase projects (e.g. `lifestyle-day-primary` and `lifestyle-day-backup`).

In **both** projects:
- Enable **Authentication → Email/Password**
- Enable **Firestore Database** (production mode)
- Go to **Firestore → Rules** and paste in the contents of `firestore.rules` (same file, both projects)

### 2. Drop in your config

Open `firebase-config.js` and replace the placeholder values in
`PRIMARY_CONFIG` and `BACKUP_CONFIG` with each project's config
(Project Settings → General → "Your apps" → Firebase SDK snippet → Config).

That's the only file you need to touch — everything else just works once
this is filled in.

`ACTIVE_WRITE_INDEX` controls where *new* registrations get saved: `0` = primary,
`1` = backup. Leave it at `0`. Flip it to `1` only once the primary project's
Firestore usage gets close to its limit — the app already reads from both
projects and merges the results, so nothing breaks when you flip it.

### 3. Create the admin accounts

There's no backend, so roles are set by hand once, directly in the Firestore console:

1. Go to `login.html` → "Create an account" → sign up like a normal club owner
   (this works for anyone — Tarik's main admin account, his second personal-link
   account, and your own hidden super-admin account all start this way).
2. In the **primary** project's Firestore console, open `users/<their-uid>`.
3. Add/edit two fields on that document:
   - `role`: `"admin"` for Tarik's main account, `"superadmin"` for your own account
   - `enabled`: `true`
   - Tarik's second account (his own personal registration link) and the 50
     club owners all stay as `role: "owner"` — no changes needed, self-signup
     already sets that.

Only `role: "owner"` accounts show up in Staff Management's club owner list —
`admin` and `superadmin` accounts are invisible there, which is what keeps
your account hidden from Tarik's view while still giving you full access.

### 4. Set the ticket price

Log in as the admin account → Staff Management → set "Price per Ticket" once.
It applies to every club owner's form automatically.

### 5. Share links

- Give the self-signup link (`login.html`) to the 50 club owners' group.
- Each club owner copies their own personal link from their dashboard and
  shares it with their members.
- Tarik and your super-admin account each have their own personal link too
  (visible on your own dashboard, same as any club owner).

## Notes

- Recycle bin entries auto-purge after 15 days — checked automatically
  whenever a recycle bin is opened (no server job needed).
- "Clean All Data" permanently deletes — always export the CSV first.
- Everything runs directly from the browser against Firestore; there is no
  backend server anywhere in this app.

## Uploading to GitHub Pages (or any host)

All 10 files must sit in the same flat folder — no `css/` or `js/` subfolder,
they were removed on purpose so drag-and-drop uploads (which flatten folders)
work correctly. If you ever reorganize files into subfolders later, update
the `<link>`/`<script>` paths in the HTML files to match.

## What's built

- `register.html` — public registration form (Name, Phone, Ticket Count →
  auto amount), owner-scoped via `?owner=` link, disabled-link message,
  global sequential 4-digit token, confirmation screen with screenshot note
- `login.html` — club owner self-signup, login, show/hide password toggle,
  live password strength meter, forgot-password email reset
- `admin.html` / `admin.js` — role-aware dashboard:
  - **Club owner**: own link + enable/disable, filters, status toggle
    (Pending/Given with Expected/Collected totals), delete → recycle bin
    (restore-only, no permanent delete), bulk select, Export CSV, Clean All Data
  - **Admin / super-admin**: Staff Management (owners list, links, enable/
    disable, remove access, ticket price) + Member Section (all clubs
    combined, owner filter, master recycle bin with permanent delete)
- `firestore.rules` — access control enforced at the database level
- `firebase-config.js` — the one file to edit with real project credentials
