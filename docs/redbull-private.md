# Energy Drink Rater: public browsing, accounts, uploads and limits

## Enable the update

For an existing installation through `0010`, apply
`database/migrations/202612040025_energy_drink_brands.sql`, then
`database/migrations/202612040026_energy_drink_open_access_limits.sql`, then
`database/migrations/202612120027_energy_drink_public_browsing.sql`, then
`database/migrations/202612130028_energy_drink_public_read_grants.sql`
in Supabase’s SQL Editor before publishing the updated frontend. Skip migrations
already applied; installations through `0027` need only `0028`. These local
files do not change the live project automatically.

For a fresh installation, apply the shared Auth/rating migration `0001`, then
`0006`, `0007`, `0009`, `0010`, `0025`, `0026`, `0027`, and `0028`. Brodle’s library migrations are
independent of this feature. Do not rerun applied migrations.

Migration `0025` adds a required `brand` field, marks all existing catalog entries
as **Red Bull**, and updates the atomic creation RPC to accept preset or custom
brands of 1–60 characters. Existing names, ratings, images, ownership, access
flags, and policies are retained. The RPC keeps a default brand for older clients
that omit the new argument; retry matching includes the brand. The page uses
`/energy-drinks`; old `/redbull` URLs redirect there and retain brand filters.
Table and bucket names keep their existing names for compatibility.

Migration `0026` opens participation to every email-confirmed account with a
public profile, except accounts blocked by an administrator. Historical
`redbull_enabled`/`redbull_access_slot` values remain in place but no longer
control access. Existing catalog entries, reviews, ownership and images are preserved.
It adds private quota/reservation tables, creation/review triggers and upload
reservation RPCs, and reduces the bucket limit for new uploads to 2 MB.

Migration `0027` opens catalog, brand, review and referenced-image reads to
everyone, including guests. It replaces the historical all-command account
guards with write-only guards. Existing account checks, rating ownership,
atomic creation, upload reservations and quotas continue to protect changes.
No saved drinks, reviews, images or quota records are rewritten. The Storage
bucket remains private: public downloads are limited to images referenced by
catalog entries; eligible owners can also read their own pending uploads.
Guests cannot read catalog author columns or private account/quota fields.

Migration `0028` repairs older projects that still lack anonymous column grants
for ratings or public usernames. Apply it even if `0027` is already applied:
otherwise guests can load the drink catalog but get `42501 permission denied`
for `redbull_rating` or `users`, leaving every score unavailable. The migration
explicitly grants only the catalog/review fields and `users(id,username)` and
adds SELECT policies. It grants no writes or private profile fields and retains
all ownership, verification/blocking and quota checks. It is safe to retry.

Historical migration `0006` preserves the catalog, reviews, signup trigger, and rating update
trigger, adds private access and uploads, and defaults accounts to **off**.
Migration `0007` expands the rating scale to **0–10** without rescaling existing
scores or resetting access flags, catalog entries, reviews, or images.
Migration `0009` removes the description column and its saved text, replaces the
entry RPC without its description argument, and requires a non-null, nonblank
flavour. Existing null/blank flavours become **Unknown flavour** so the catalog
stays available; replace these placeholders in Table Editor when the flavour is
known. Existing ratings, images, access flags, and RLS protections are retained.
Migration `0010` repairs a remaining legacy 1–5 rating constraint to accept 0–10,
including databases already using the description-free entry RPC.

If saving a score such as 9 fails with code `23514` and constraint
`redbull_rating_rating_check`, apply `0010` and retry the existing form. Do not
rerun `0007` after `0009`, because it recreates the obsolete description RPC.
The frontend shows a specific rating-scale message for this failure. Other
unrecognised database errors include only a safe reference code, never raw
backend messages or failing-row data.

## Participation and blocking

Browsing, searching, brand filters, drink details, reviews and catalog images
are public after `0027`. The homepage's brand links are public as well. Guests
see a login link in place of rating/addition controls, preserving the selected
brand when returning from login.

The guest page includes Log in and Sign up buttons, a visible catalog count,
catalog loading/error states with retry, and Clear filters when a search has
no matches. Reviews load independently: a review failure does not hide drinks,
and unavailable scores are labeled instead of being called unrated. Guest
drink details show the reviews and account links without editing controls.

No invitation or manual enabling is required to participate after `0026`. New accounts must
confirm their email through Supabase Auth. The database reads confirmation from
`auth.users`; signup metadata cannot claim verification. Only verified,
unblocked accounts can rate, write opinions, add drinks or upload images.
Guests, unconfirmed accounts and blocked accounts may browse but cannot change
data. Blocking an account revokes participation, rather than public read access.

To block an account, use **Table Editor → public.users → energy_drinks_blocked**,
or run this SQL with the actual public username:

```sql
update public.users
set energy_drinks_blocked = true
where lower(username) = lower('USERNAME_TO_BLOCK');
```

Set it to `false` to restore access. Browser users cannot read or change this
column, or read/modify quota records. No flag or privileged key is added to the
frontend environment. Shared Auth still works across both sites; Brodle remains
playable by guests. No emails or passwords are copied into profiles, reviews,
catalog data, custom storage, or logs.

Energy Drink Rater checks participation access on entry, on focus/visibility
changes, and when **Check access** is pressed. The catalog stays visible during
these checks. Database and Storage policies enforce confirmation and blocking
on writes, including when an already-open page has stale UI.
Public usernames remain readable for shared-account attribution.

## Server-enforced limits

Each account gets rolling windows, rather than a reset at midnight:

- 5 new drinks per 24 hours.
- 10 image upload attempts per 24 hours, with 2 MB per file.
- 60 review changes per hour and 200 per 24 hours, including deletions and the
  first review on a new drink. Unchanged saves do not consume usage.
- 50 stored or pending images per account and 200 across the entire bucket.

Advisory locks serialize quota checks. Catalog/review triggers cover direct
database API writes as well as the UI. Failed database transactions roll back
their usage. Idempotent drink retries and reuse of an already stored image do
not consume another allowance. Successful review/image deletion does not refund usage.
Opinion length is also enforced for new/updated reviews (2,000 characters),
without rewriting historical reviews.

Image uploads first call `reserve_energy_drink_upload(path)`. A durable
10-minute reservation counts an attempt and holds capacity, including when
the upload subsequently fails. Retrying an active reservation is free. Storage
RLS denies unreserved/expired paths and overwrites. Cleanup first calls
`release_energy_drink_upload(path)`; active reservations cannot be deleted and
reuploaded repeatedly. The original referenced-image deletion guard remains.
Quota history older than 30 days is pruned when that account next writes.

The shared image cap limits storage growth across multiple accounts. These are
account limits, not IP/device limits: they do not prevent repeated signups or
bound image-download bandwidth. Auth rate limits and email confirmation remain
project settings. Admin imports without an end-user JWT bypass account quotas.

## Add a drink and review it

Verified members choose **Add a drink** and fill in:

- Required brand, name, and flavour, with an optional source link.
- Brand presets: Red Bull, Monster, Rockstar, Burn, HELL, and Celsius. Choose
  **Custom brand…** to enter another brand name (up to 60 characters).
- Optional HTTPS image URL, or a JPG/PNG/WebP/GIF upload up to 2 MB.
- Required 0–10 rating and optional opinion (up to 2,000 characters).

**Add drink and save rating** commits both database rows in one transaction. A
failed first review cannot leave a partial catalog entry. The new drink and its
saved review appear immediately. Zero is a valid score; an empty selection is
separate from zero. Source links may be blank, including for multiple entries. Creation uses the current Auth ID; clients
cannot supply another author. The same request ID can be retried without a
duplicate. Duplicate source links show a useful error instead of overwriting an
existing drink. Existing review editing, deletion, sorting, and per-account
browser drafts remain available. Only rating owners can edit/delete their reviews.
Results load automatically. The catalog uses compact, equal-size product tiles.
Open a tile to see the full image and reviews and edit your rating in a detail
panel. **Save review** saves only that drink; other unsaved ratings stay as drafts.
Closing the panel keeps its draft. If ratings fail to load, **Try again** retries the load.
The detail panel wraps all 0–10 buttons into the available width; **Clear** sits
beside the rating label. The new-drink form's picker remains horizontally
scrollable on narrow screens.

**Drink brand** lists only brands present in the saved catalog, including custom
brands. Unused presets do not appear in the filter. **All brands** resets it. This combines with the name/flavour/brand
search and existing average-rating ordering. Custom brand options are grouped
case-insensitively. Each drink card shows its brand. Filtering does not clear
rating drafts. After adding a drink, filters reset so the new entry is visible.

The homepage's Energy Drink Rater branch discovers saved brands for everyone
and turns them into subnodes. Brand names are deduplicated case-insensitively and custom brands
appear automatically when returning to the homepage. Large branches expand
vertically to keep labels readable.

Each brand node links to `/energy-drinks?brand=…`, which selects the corresponding
catalog filter. Changing the dropdown updates that URL; **All brands** removes
the parameter. Brand links retain their filter through normal login. Unknown or
removed brands fall back to All brands after catalog loading. Query values are
encoded and login return paths accept only a single validated brand parameter.
Migration `0027` is required for public brand discovery; `0025` supplies the brand field.

Direct client inserts/updates/deletes on the catalog are denied. Catalog changes
outside this creation flow remain manual database administration.

## Images

The migrations configure the **private** `redbull-images` bucket with a 2 MB limit
and allowed MIME types `image/jpeg`, `image/png`, `image/webp`, and `image/gif`.
Supabase Storage must be enabled, and its project-wide upload limit must allow
2 MB. Existing larger images are retained. No public bucket setting, service-role key, or frontend bucket-creation
permission is needed.

Uploads are scoped to the current user and entry, with content hashes in their
paths. Existing images cannot be overwritten. Everyone can download images
referenced by catalog entries through the Storage API after `0027`. Eligible
owners can also read their own pending uploads; other unreferenced files stay
private. The UI uses temporary
blob URLs and releases them on unmount; no public or long-lived signed URLs are
stored in the table. External image links remain on their original external
hosts and may be publicly accessible there.

If saving fails, the client attempts to remove its unreferenced upload. Storage
RLS prevents deleting any image referenced by a committed drink. An interrupted
upload/cleanup may leave an unreferenced object; an administrator can remove it
in Storage. If uploading fails, the form stays filled and offers image URLs as
an alternative. URL-only entries do not depend on uploads working.

The old static JSON catalog exports were moved out of `public/` into
`tools/catalog/data/`; they are retained as local archives and are no longer shipped
as a public catalog fallback.

## Verification

`npm test` checks historical and current migrations in embedded PostgreSQL.
Checks cover public drink/review/brand reads, public referenced images,
guest write denial, verified third-account participation, unconfirmed/blocked write denial,
private quota tables, hourly/daily windows, direct-write limits, upload reservation
expiry/retries, rolled-back Storage probes, pending-capacity accounting,
storage caps, preserved data, and the historical two-account cap,
non-escalation, restrictive guards over legacy permissive policies, atomic
creation and retries, rating ownership, private upload paths, image cleanup,
access revocation, brand backfill/validation, custom brands, brand-aware retries,
and brand filtering. Catalog interaction tests exercise guest/ineligible browsing,
write guards, eligible review saves and access revocation. Rendered-markup tests cover form/filter labels; service tests
verify that the normalized brand is sent to the RPC. Current browser checks are
unavailable. Apply the migrations and confirm access/uploads in the actual Supabase
project before publishing; local checks do not change live settings or data.

Supabase references: [standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads),
[Storage RLS](https://supabase.com/docs/guides/storage/security/access-control),
[bucket restrictions](https://supabase.com/docs/guides/storage/buckets/creating-buckets),
[Storage uploader permission probes](https://github.com/supabase/storage/blob/master/src/storage/uploader.ts).
The reservation RPC commits separately because Storage rolls back its permission
probes; writing quota counters in an RLS predicate would lose those counters.
