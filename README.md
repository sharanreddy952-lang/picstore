# Wraply store: payments, photo uploads, My orders and an AI gifting assistant

React 19 + Vite storefront, FastAPI backend (PostgreSQL or SQLite). Deploy with Docker Compose (see `docs/RUNBOOK.md`).

## What the backend does

| Area | Files | Summary |
|---|---|---|
| **Customer accounts** | `routes_auth.py`, `AuthPage.jsx` | Email/password, Google and personal Microsoft sign-in; guest checkout remains available. |
| **Razorpay payments** | `orders.py`, `routes_payments.py`, `razorpay.py` | Server-priced orders, signature-verified checkout, `order.paid` webhook, idempotent `mark_paid` shared by verify/webhook/reconciliation, amount checks, COD saved server-side. |
| **Photo uploads** | `uploads.py`, `storage.py` | Photos upload when chosen, validated by real file type and size, attached to the order at checkout, readable only by staff, auto-deleted when unclaimed or after retention. |
| **My orders** | `orders.py` (`tracking_view`) | Real status timeline per order (order number + phone verified on every lookup). Customers *request* cancellation; staff decide. |
| **Shopping carts** | `routes_cart.py`, `CartContext.jsx` | Database-backed guest and account carts with item CRUD, guest merge, and browser-local photo previews. |
| **Staff API** | `routes_admin.py` | List/inspect orders, download photos, set shipped/delivered/cancelled, work queue of handoffs. |
| **AI assistant** | `agent/` | LangGraph tool-using agent: gifts, frames, store info and handoff to humans. Order tracking is handled on My orders. |
| **Photo design previews** | `design_previews.py`, `DesignPreviews.jsx` | Selectable frame, collage, canvas, mug and portrait styles; optional OpenAI recommendations and separately billed OpenAI image editing. Selected styles are saved with cart/order items; original photos stay unchanged. |
| **Operations** | `maintenance.py`, `logging_setup.py`, `main.py` | Webhook reconciliation, order expiry, upload purge, SQLite backups, JSON logs with request ids, `/healthz` `/readyz`, fail-fast production config checks, security headers, rate limits. |

```
Browser ─ photos ─▶ POST /api/uploads ───────────────┐
        ─ checkout ▶ POST /api/payments/razorpay/order ─▶ Razorpay        (items + photo ids + customer; prices from catalog)
        ─ verify ──▶ POST /api/payments/razorpay/verify
Razorpay ─────────▶ POST /api/payments/razorpay/webhook  (order.paid)
Browser ─ My orders ▶ POST /api/orders/lookup · /cancel-request
Browser ─ chat ────▶ POST /api/agent/chat ─▶ LangGraph agent ─▶ catalog · handoffs
Browser ─ account ▶ /api/auth/* ─▶ PostgreSQL/SQLite (customer accounts and sessions)
Staff ─ curl ──────▶ /api/admin/*   (X-Admin-Token)
```

## Run locally

```bash
npm install && npm run dev                              # storefront on :5173

python -m venv .venv && source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp backend/.env.example backend/.env                     # add Razorpay test keys (+ OPENAI_API_KEY, ADMIN_TOKEN)
npm run backend                                          # API on :8000
pytest                                                   # 44 logic tests, no network or keys needed
```

After editing `collectionData.js`, `frameData.js` or `products.js`: `npm run catalog` and commit `backend/catalog.json` (CI fails if it is stale).

Run the backend from the project root in PowerShell (with your virtual environment activated):

```powershell
python -m pip install -r requirements.txt
python -m backend.server
```

Run this command from the project root. On Windows the entry point selects the event loop required by
the PostgreSQL AI checkpointer. Importing `backend.main` requires the project root on the Python import path.
The requirements include `tzdata` so `ZoneInfo("Asia/Kolkata")` works on Windows without a system timezone database.

### Local AI safety checks

The assistant and AI photo recommendations/generation require additional local safety models.
Install them in a separate environment, from the project root:

```powershell
python -m venv .venv-safety
.\.venv-safety\Scripts\python.exe -m pip install -r requirements-safety.txt
.\.venv-safety\Scripts\python.exe -m spacy download en_core_web_sm
.\.venv-safety\Scripts\python.exe -m backend.agent.install_safety_models
.\.venv-safety\Scripts\python.exe -m backend.server
```

The setup downloads public model files (including a large prompt-injection classifier) and needs
internet access and substantial disk space. Keep `backend/data/safety-models` private and persistent;
do not commit it. The image check uses the Apache-2.0 Falconsai NSFW classifier instead of NudeNet.
Exact public catalog names in catalog tool results are exempt from person-name redaction; other
PII types are still redacted.
Once installed,
checks use local models; no customer text or photos are sent to a moderation service. The existing
OpenAI assistant and photo features still send the checked inputs to OpenAI when used.

Chat text is checked for injection and abusive language, and detected personal information is redacted
before LangGraph and its new checkpoint namespace. Model/tool text is checked before use. The assistant
directs tracking to `/orders`, rather than asking for a phone number in chat. AI photo inputs and
generated images are checked locally; regular uploads and non-AI checkout are unchanged.
Checks fail closed (422 for rejected content, 503 when unavailable). They are probabilistic and designed
for English, can miss or wrongly flag content, and do not detect every type of unsafe image or personal
information. Other languages, image violence and instructions embedded in pictures are not reliably covered.
Do not treat them as a guarantee or use them as a substitute for human review. Opaque encrypted model
reasoning cannot be inspected. Existing checkpoints and browser history created before these changes
are not deleted. Avoid entering sensitive information in chat.

Models load lazily and use CPU and memory; checks add latency, particularly on the first request.
On the development machine, a synthetic offline check took about 17 s cold / 0.3 s warm for text
and 21 s cold / 0.3 s warm per image (three warm samples). These are not end-to-end latency guarantees.
The existing per-process IP and session rate limits remain in use rather than adding a second limiter.
The default Docker image does not include these optional models/dependencies; provision a custom image
and persistent model files before enabling AI there. Other store functions do not require them.

### PostgreSQL / Supabase

Set `DATABASE_URL` to your PostgreSQL connection URI in the private `backend/.env` or root `.env`
(environment variables take precedence, followed by `backend/.env` and then root `.env`).
For Docker Compose, both files are passed to the backend containers, with `backend/.env` taking precedence.
Never put credentials in frontend `VITE_` variables, source files, or example files.
URL-encode special characters in the username and password. TLS defaults to `sslmode=require`;
for certificate and hostname verification, configure `sslmode=verify-full` and an appropriate `sslrootcert`.
If the Supabase direct hostname is IPv6-only and your network lacks IPv6, use the Supabase-provided
IPv4-compatible session pooler connection string.

Run `backend/postgres_schema.sql` before starting the API (safe to re-run; it also adds `uploads.data`
to tables created by an earlier version). Startup verifies the business-table columns but does not migrate them.
Orders, webhooks, handoffs and uploads, including the photo bytes (`uploads.data`), then use PostgreSQL.
Photos count towards the database size and plan limits (up to 8 MB each).

### Customer sign-in

The signup SQL is in `backend/postgres_schema.sql`: run the whole script in your PostgreSQL SQL
editor before starting the API. It creates `auth_users`, `auth_identities`, and `auth_sessions`,
with row-level security enabled. SQLite tables are created automatically. Passwords are stored
as Argon2 hashes and sessions use an HttpOnly cookie; only a hash of the session token is stored.

Set `AUTH_SECRET` to a random secret of at least 32 characters in the private `backend/.env`.
Set `AUTH_PUBLIC_URL` to the exact public storefront origin (for example `http://localhost:5173`
locally, or `https://your-domain.com` in production). Serve `/api` on the same origin as the
storefront; a separate `VITE_API_BASE_URL` is not supported for account sign-in. Production
requires HTTPS and the same `AUTH_SECRET` on every instance.

To enable Google, create an OAuth web application and add the callback
`<AUTH_PUBLIC_URL>/api/auth/google/callback`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
To enable Microsoft personal accounts, register a web application supporting personal Microsoft
accounts and add `<AUTH_PUBLIC_URL>/api/auth/microsoft/callback`. Set `MICROSOFT_CLIENT_ID`
and `MICROSOFT_CLIENT_SECRET`. Restart the backend after changes. Without provider credentials,
email/password sign-in still works and the provider button reports that setup is needed.
Provider accounts are separate from email/password accounts, even when email addresses match;
they are not automatically linked. Microsoft work/school accounts are not supported.

Account emails are not verified and password reset is not implemented. Add an email verification
and recovery service before relying on these accounts for sensitive data. Authentication rate
limits are in-memory and per process; deploy a shared limiter before using multiple workers.
Profile details, addresses, and remembered orders remain browser-local and are not linked to
the account. Sign-out ends the Wraply session only. Guest browsing and checkout remain available.

### Shopping carts

Run the updated `backend/postgres_schema.sql` before restarting the API to create `carts`,
`cart_items`, and `cart_imports` with row-level security. SQLite creates the same tables at startup.
The cart API supports `POST /api/cart/resolve`, `GET /api/cart`, `POST /api/cart/items`,
`PUT /api/cart/items/{item_id}`, `DELETE /api/cart/items/{item_id}`, and `DELETE /api/cart`.
Cart operations use a same-origin HttpOnly guest cookie or the signed-in session; cart IDs alone
do not grant access. Edits use version checks, and checkout still obtains trusted prices from the
server catalog. A cart holds up to 50 distinct items, with at most 25 of each item.

Existing browser carts are imported once. Guest items merge into the account cart on sign-in;
if the merge exceeds either limit, the guest must reduce their cart before signing in again.
Guest carts stay associated with the browser cookie; signed-in carts follow the account. Signing
out starts a separate guest cart. Photo and design thumbnails stay on the original browser and
are not uploaded to the cart database, so another device may show no preview. Original uploads
continue to follow the existing unclaimed-upload retention policy; saving a cart does not extend it.
Cart and import records have no automatic expiry; configure database retention as appropriate.
If the database cannot save a cart, the app reports the failure and checkout is unavailable.

### Administrator accounts

Run the updated `backend/postgres_schema.sql` before restarting the backend. It creates
`admin_users` (with row-level security); SQLite creates it automatically. Bootstrap the first
administrator only after they have signed up and you have independently confirmed their exact
account ID. Email/password addresses are not verified, and different sign-in methods may have
separate IDs even for the same email:

```sql
SELECT id, email, full_name FROM auth_users WHERE email = 'admin@example.com';

-- Replace with the independently confirmed account ID from the query above.
INSERT INTO admin_users (user_id) VALUES ('ACCOUNT_ID') ON CONFLICT (user_id) DO NOTHING;
```

Sign in as that account and open `/admin/users` to create additional email/password administrators.
Choose a unique, strong initial password, communicate it securely, and have the new administrator
change it immediately on the same page. This page creates new accounts; it does not promote existing
accounts. To revoke access, a database administrator can delete the corresponding `admin_users` row;
authorization is checked on every request.

Administrators can use all existing staff endpoints, including orders, customer photos, and handoffs,
and can create other administrators. Existing `ADMIN_TOKEN` integrations continue to work for staff
endpoints but cannot manage administrators. Account emails are not verified; MFA, password recovery,
and security audit logs are not implemented. Do not rely on these accounts for production-sensitive
access until those controls are in place.

To copy photos stored on local disk into PostgreSQL, run `python -m backend.migrate_photos`. It verifies
checksums, is safe to re-run, leaves local files and SQLite untouched, and also copies any order that owns
a copied photo (with its items, events and handoffs). Other SQLite orders are not copied.

When the assistant is enabled, it creates and manages its
checkpoint tables in a separate `wraply_agent` schema; the database role needs schema-creation and
DDL permissions. That schema must not grant usage to `PUBLIC`, `anon`, or `authenticated`.
Existing SQLite data and assistant conversations are not automatically copied. Plan and verify a
separate data migration and retain the original SQLite files before switching.

With PostgreSQL, the app does not create database backups. Configure and test Supabase/PostgreSQL
backups separately; they include the photos. The app serializes its write transactions
using a PostgreSQL advisory lock; external writers must coordinate separately.

## Photo design previews

In the frame shopping catalog, users can select a frame before uploading photos.
The selected frame is retained when photos are added, replaced or removed; sample photos are labeled.
Photos must finish uploading and personalization must be saved before the frame can be added to the cart.

After uploading photos on a product or frame page, browse **50 design styles**, ten in each category:

- **Photo frames**: classic, modern, oak, walnut, gold, coastal white, arched, round, floating glass and floral.
- **Collages**: grid, instant prints, heart, filmstrip, triptych, mosaic, circle, scrapbook, diagonal and panorama.
- **Canvas prints**: gallery, warm, trilogy, panoramic, square, shadow-box, botanical, brushstroke, geometric and midnight gallery.
- **Mugs**: white, color-pop, black, enamel, latte, heart-handle, floral, geometric, wraparound and travel tumbler.
- **Artistic portraits**: charcoal, vintage watercolor, oil painting, graphite, pastel, pop art, vector, storybook, ink-and-wash and stained glass.

Use the category counts and search box to find a style. **Generated images** filters to completed AI results
so you can preview and download them together. Downloads are for generated PNGs only, not instant templates.
The instant style references are browser-rendered mockups using the original photos; portrait references use photo filters.
When more photos are uploaded than a template has slots, its instant preview combines them in a grid.
These instant style references approximate the art direction; generate an image to see the actual AI artwork.
Click a preview or **Select & checkout** to add the selected design and open checkout immediately.
Uploads must finish first; product pages still require both photos. No order or payment is submitted automatically.
On frame pages, gallery designs can be ordered directly for **INR 1,499** without selecting a shopping-catalog frame.
If a shopping frame is already selected, it remains the base item. Product-page designs retain the product's price,
quantity, variant and personalization. In-progress image generation must finish before selecting a design.
Checkout shows a large preview using the chosen layout and photos, or the chosen generated image when available.
Small JPEG thumbnails (at most 320 pixels per side, up to six photos) are stored separately in this browser,
so checkout previews survive navigation and refresh without relying on temporary blob URLs.
Removing the cart item or clearing the cart also removes its preview; full-resolution artwork is not stored there.
Storage/preview failures are displayed and prevent redirecting to checkout.
The style name appears in the cart and checkout; its validated `design_id` is persisted with the order for fulfillment.
Existing SQLite databases receive the nullable order-item column automatically at startup; PostgreSQL
schemas must already include it. Older carts remain compatible.
Existing non-gallery shopping-frame personalization and cart actions remain available.
Generated artwork remains download-only and is not saved with server-side orders; its checkout thumbnail is a preview only.

For AI recommendations, put `OPENAI_API_KEY` in **`backend/.env`**, not `.env.example`,
and set `AGENT_MODEL` to an OpenAI vision-capable model available to your account (default `gpt-6.2-sol`).
Install the local AI safety dependencies and models as described above, and restart the API after changing the environment.
Never put an API key in frontend code or a committed example file.

Click **Analyze my photos with AI** to consent to sending up to the first three uploaded photos to OpenAI.
The backend strips metadata and resizes these copies to at most 1024 pixels per side; the originals stay unchanged.
AI suggests 3-5 templates with reasons. Without a configured key, templates still work and the AI button explains why it is unavailable.
OpenAI credential, model access, quota and timeout errors are reported separately; `ai_available` alone does not verify provider access.
Failures are shown explicitly; ordinary templates are never presented as AI recommendations.
The endpoint accepts only unclaimed, non-deleted uploads, allows 10 requests per IP per 10 minutes,
and shares the assistant's `AGENT_DAILY_TURN_CAP` budget.

### Generate new images with OpenAI

Put a private **replacement** key in `backend/.env` (never in chat, frontend code or `.env.example`):

```dotenv
OPENAI_API_KEY=your_private_replacement_key
OPENAI_IMAGE_MODEL=gpt-image-2.6-flare
OPENAI_IMAGE_QUALITY=low
OPENAI_IMAGE_DAILY_CAP=20
```

`OPEN_AI_KEY` is accepted as an alias; a nonempty `OPENAI_API_KEY` takes precedence.
`DEPLOYMENT_MODEL=openai:gpt-5-mini` is a text-model setting and is not used for image editing.
The image model must support OpenAI's Images Edit API and be enabled for your API project.
API billing and, where required, organization verification are separate from a ChatGPT subscription.
Install the local AI safety dependencies and models as described above, and restart the API after changing settings.

Click **Generate AI image (paid)** on an individual design to send all uploaded photos (up to six) as resized, metadata-stripped
photos to OpenAI. Before generating, choose the image size, background, frame (not used for mugs), number of
images (1-10) and optional extra instructions (500 characters). Defaults: one 1024x1024 PNG, automatic
background and frame, no extra instructions, `low` quality. Custom sizes need a GPT Image 2.5/2.6 model.
With multiple photos, generation requests one combined design using every uploaded photo; results may vary.
Each style has its own art direction: portrait styles request their named artistic medium,
while frames, collages, canvases and mugs request their specific product mockup. Faces and details may change; results are not guaranteed
to be print-ready or purchasable. The original uploads and cart stay unchanged.
Generated images are labeled separately from templates and can be downloaded.
They remain in browser memory only and disappear when photos are replaced or the product/frame page is left.
Opening or closing the frame personalizer preserves generated results and in-flight requests.

Generation requires explicit consent, accepts only unclaimed, non-deleted uploads,
and is limited to 3 attempts per IP per 10 minutes, one in-flight edit per API process,
and `OPENAI_IMAGE_DAILY_CAP` images globally per day. Images from failed provider calls count toward the cap.
Provider retries are disabled to avoid accidental duplicate paid requests.
These limits are in-memory and reset on API restart; also configure project spending limits in OpenAI.
The daily image budget is separate from the assistant budget.
Generation can take several minutes; leaving the page or timing out does not guarantee cancellation or a refund.
See the [OpenAI image editing API](https://developers.openai.com/api/reference/resources/images/methods/edit) for model and account requirements.

## Deploy

`docker compose up -d --build` runs `web` (nginx + built storefront), `api` and `maintenance`. Follow the go-live checklist in **`docs/RUNBOOK.md`** (Razorpay live keys + webhook, TLS, CSP switch, uptime check, backup restore test). In `APP_ENV=production` the API refuses to start with unsafe settings.

## Honest limits

- **Single server by design**: in-memory rate limits and per-session locks mean exactly one API process, even with PostgreSQL. Use shared coordination and object storage before scaling out.
- **No customer emails yet**: customers follow status on *My orders* (remembered per browser, or found with order number + phone).
- **Refunds are manual** in the Razorpay Dashboard; the assistant never promises them. Add your refund/cancellation rules to `backend/agent/store_info.py` once decided.
- **Shipping copy is inconsistent in the storefront** (cart: free from ₹999; checkout: always free; server charges none). Decide and align.
- Assistant chat history is not auto-purged; see the privacy section of the runbook.
