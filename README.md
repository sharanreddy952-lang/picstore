# Wraply store: payments, photo uploads, My orders and an AI gifting assistant

React 19 + Vite storefront, FastAPI backend (PostgreSQL or SQLite). Deploy with Docker Compose (see `docs/RUNBOOK.md`).

## What the backend does

| Area | Files | Summary |
|---|---|---|
| **Razorpay payments** | `orders.py`, `routes_payments.py`, `razorpay.py` | Server-priced orders, signature-verified checkout, `order.paid` webhook, idempotent `mark_paid` shared by verify/webhook/reconciliation, amount checks, COD saved server-side. |
| **Photo uploads** | `uploads.py`, `storage.py` | Photos upload when chosen, validated by real file type and size, attached to the order at checkout, readable only by staff, auto-deleted when unclaimed or after retention. |
| **My orders** | `orders.py` (`tracking_view`) | Real status timeline per order (order number + phone verified on every lookup). Customers *request* cancellation; staff decide. |
| **Staff API** | `routes_admin.py` | List/inspect orders, download photos, set shipped/delivered/cancelled, work queue of handoffs. |
| **AI assistant** | `agent/` | LangGraph tool-using agent: gifts, frames, store info, order tracking, handoff to humans. It never takes payment or changes orders. |
| **Photo design previews** | `design_previews.py`, `DesignPreviews.jsx` | Selectable frame, collage, canvas, mug and portrait styles; optional OpenAI recommendations and separately billed OpenAI image editing. Selected styles are saved with cart/order items; original photos stay unchanged. |
| **Operations** | `maintenance.py`, `logging_setup.py`, `main.py` | Webhook reconciliation, order expiry, upload purge, SQLite backups, JSON logs with request ids, `/healthz` `/readyz`, fail-fast production config checks, security headers, rate limits. |

```
Browser ─ photos ─▶ POST /api/uploads ───────────────┐
        ─ checkout ▶ POST /api/payments/razorpay/order ─▶ Razorpay        (items + photo ids + customer; prices from catalog)
        ─ verify ──▶ POST /api/payments/razorpay/verify
Razorpay ─────────▶ POST /api/payments/razorpay/webhook  (order.paid)
Browser ─ My orders ▶ POST /api/orders/lookup · /cancel-request
Browser ─ chat ────▶ POST /api/agent/chat ─▶ LangGraph agent ─▶ catalog · orders (read-only) · handoffs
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
Small JPEG thumbnails (at most 320 pixels per side, up to six photos) are stored with the cart in this browser,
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
Install `requirements.txt` and restart the API after changing the environment.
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
Install `requirements.txt` and restart the API after changing settings.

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
- **No customer emails yet**: customers follow status on *My orders* (remembered per browser, or found with order number + phone) and via the assistant.
- **Refunds are manual** in the Razorpay Dashboard; the assistant never promises them. Add your refund/cancellation rules to `backend/agent/store_info.py` once decided.
- **Shipping copy is inconsistent in the storefront** (cart: free from ₹999; checkout: always free; server charges none). Decide and align.
- Assistant chat history is not auto-purged; see the privacy section of the runbook.
