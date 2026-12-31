# Wraply runbook

## 1. Go-live checklist

1. **Server**: Docker host with a persistent disk. `cp backend/.env.example backend/.env` and fill it in.
   - `APP_ENV=production`, `TRUST_PROXY=1`, `ALLOWED_ORIGINS=https://your-domain`
   - Razorpay **live** keys, `RAZORPAY_WEBHOOK_SECRET`, `ADMIN_TOKEN` (`python -c "import secrets; print(secrets.token_urlsafe(32))"`)
   - `OPENAI_API_KEY` if you want the assistant
   - `DATABASE_URL` for PostgreSQL/Supabase (root `.env` or `backend/.env`); omit it for SQLite
   - In production the API refuses to start if any of these are unsafe; the log lists what to fix.
2. **TLS + domain** in front of the `web` container (cloud load balancer, Caddy or Cloudflare). Add HSTS there.
3. `docker compose up -d --build` -> three containers: `web` (nginx), `api`, `maintenance`.
4. **Razorpay Dashboard -> Webhooks**: URL `https://your-domain/api/payments/razorpay/webhook`, same secret as `.env`, event **order.paid**.
5. **Test with test keys first** (APP_ENV can stay `production`; a warning is logged), then switch to live keys and restart:
   - Online payment (card/UPI) completes and the order shows under *My orders*.
   - Pay, then close the tab immediately: the order still becomes `paid` (webhook).
   - COD order; upload photos in a product and a frame order; cancellation request.
   - Assistant answers a gift question and directs order tracking to My orders.
6. **CSP**: nginx sends `Content-Security-Policy-Report-Only`. After the test orders above show no violations in the browser console, rename it to `Content-Security-Policy` in `deploy/nginx.conf`.
7. **Monitoring**: uptime check on `https://your-domain/readyz` (200 = database and photo storage OK). Alert on non-200.
8. **Verify a backup restores** (section 4) before you need one.

## 2. Day-to-day operations (staff API)

The examples below use `-H "X-Admin-Token: $ADMIN_TOKEN"`. Signed-in administrator accounts can
also use staff endpoints; see the administrator setup in the README. Admin account management requires
a signed-in administrator and does not accept the integration token alone.

```bash
H="X-Admin-Token: $ADMIN_TOKEN"; API=https://your-domain/api/admin

curl -H "$H" "$API/orders?status=paid"                    # new paid orders (also: cod_confirmed, needs_review ...)
curl -H "$H" "$API/orders/WRP-261029-AB12"                # customer, address, items + personalization text, photos, timeline
curl -H "$H" -o photo.jpg "$API/uploads/up_xxxxxxxx"      # download a customer's photo (ids are in the order detail)

curl -H "$H" -H "Content-Type: application/json" -X POST "$API/orders/WRP-261029-AB12/status" \
  -d '{"status":"processing"}'                            # processing | shipped | delivered | cancelled
curl -H "$H" -H "Content-Type: application/json" -X POST "$API/orders/WRP-261029-AB12/status" \
  -d '{"status":"shipped","carrier":"Blue Dart","tracking_id":"BD123"}'

curl -H "$H" "$API/handoffs"                              # work queue: cancellation requests, assistant handoffs, payment problems
curl -H "$H" -X POST "$API/handoffs/12/resolve"
```

Customers see status changes immediately on *My orders*; the assistant does not perform order lookups.

**Work queue (`/handoffs`) reasons**
| reason | what happened | what to do |
|---|---|---|
| `cancellation_request` | customer asked to cancel | Decide; if yes, set status `cancelled` (resolves the request) and refund in the Razorpay Dashboard |
| `amount_mismatch` / `paid_after_cancel` | money arrived that doesn't match the order (order is `needs_review`) | Check the payment in Razorpay; fix or refund, then set a status |
| `refund`, `replacement`, `complaint`... | the assistant handed a customer over | Contact the customer; resolve when done |

Refunds are never automatic: issue them in the Razorpay Dashboard.

## 3. Background jobs (the `maintenance` container)

Every 5 min: reconcile unpaid orders against Razorpay (recovers payments whose webhook was lost) and expire unpaid orders after 24 h.
Hourly: delete uploads never attached to an order (48 h) and photos of delivered/cancelled orders older than 180 days.
Daily with SQLite: online backup, last 14 kept in `backend/data/backups`. PostgreSQL backups must be configured separately.
Run any job once: `docker compose exec api python -m backend.maintenance reconcile|expire|purge|backup`.

## 4. Backup and restore

With SQLite, protect the `wraply-data` volume (`wraply.db`, `agent.db`, `uploads/`, `backups/`).
- Copy `backups/` and `uploads/` **off the server** daily (rsync, cloud snapshot of the disk, or `docker run --rm -v wraply-data:/d -v $PWD:/b alpine tar czf /b/wraply-data.tgz -C /d .`). Backups on the same disk do not survive losing the disk.
- Restore: stop `api` and `maintenance`, copy the chosen `wraply-YYYYMMDD-HHMMSS.db` over `wraply.db` (delete `wraply.db-wal` / `-shm`), restore `uploads/`, start the containers, check `/readyz`.

With PostgreSQL, configure and test a provider backup or `pg_dump`/restore procedure for both
the business tables and `wraply_agent` schema. The SQLite backup job does not back up PostgreSQL;
the explicit `backup` command fails rather than creating a misleading SQLite backup. Photos are
in `uploads.data`, so database backups include them. After a restore, verify `/readyz`.

## 5. Troubleshooting

| symptom | check |
|---|---|
| API won't start | `docker compose logs api`: it lists unsafe production settings |
| Customers pay but orders stay "Waiting for payment" | Webhook delivery log in Razorpay Dashboard (signature errors = wrong `RAZORPAY_WEBHOOK_SECRET`). Run `... backend.maintenance reconcile` |
| "Too many requests" for everyone | `TRUST_PROXY`/nginx real-IP setup: all visitors share one IP (see comment in `deploy/nginx.conf`) |
| Photo upload fails | `/readyz` storage check, disk space, nginx `client_max_body_size` |
| Assistant button missing | `GET /api/agent/health`; `OPENAI_API_KEY` set? daily cap reached (`AGENT_DAILY_TURN_CAP`)? |
| AI safety checks unavailable | Install the local safety dependencies and models described in the README and restart the API. The default container image does not include them. |
| Photo AI recommendations unavailable | `GET /api/design-previews`: check `ai_available`. Set `OPENAI_API_KEY` in `backend/.env`, install `requirements.txt`, restart the API. `AGENT_MODEL` must be an OpenAI model that supports vision. Template previews do not require a key. |
| OpenAI image generation unavailable | `GET /api/design-previews`: check `image_generation_available`. Configure a private `OPENAI_API_KEY` (alias `OPEN_AI_KEY`) in `backend/.env`, install requirements and restart. `OPENAI_IMAGE_MODEL` defaults to `gpt-image-2.6-flare` and `OPENAI_IMAGE_QUALITY` to `low`; `gpt-5-mini` is not an image-editing model. Check OpenAI API billing, model access and organization verification. |
| OpenAI edit failed or timed out | UI errors distinguish credentials, permissions, billing/rate limits, invalid edits and timeouts. Review provider usage before retrying: failed/time-out calls may incur charges. `OPENAI_IMAGE_DAILY_CAP` is separate from the assistant budget and counts requested images. No automatic retries. |
| `/readyz` 503 | `problems` lists `database` or `storage` |

Every response carries `X-Request-ID`; the same id is on each log line (JSON logs) for that request.

## 6. Data and privacy

- Stored: name, email, phone, address, order contents, uploaded photos, assistant conversations (SQLite `agent.db` or PostgreSQL `wraply_agent`, keyed by an anonymous browser id; may contain order numbers and phone numbers customers typed).
- Logs contain request paths and ids only: no bodies, phones or addresses.
- Photos of finished orders are deleted after `UPLOAD_RETENTION_DAYS`. Order records are kept; delete them per your own retention policy and applicable law. Publish a privacy policy that covers the above.
- Assistant conversation history is not purged automatically; apply an appropriate retention policy to `agent.db` or the PostgreSQL checkpoint tables.
- Photo design previews use local browser mockups. Only when the customer clicks **Analyze my photos with AI** are up to three resized, metadata-stripped copies sent to OpenAI for recommendations. Cover this third-party processing in your privacy policy. Recommendations are not stored in the database; original uploads retain the existing retention policy.
- Selecting a preview or **Select & checkout** sends no photos to an AI provider: it saves the cart and opens checkout with a preview. Direct gallery orders on frame pages are priced server-side at the catalog's frame price (INR 1,499); no base frame is required. The style name is shown in cart/checkout details and the validated `design_id` is stored on the order item for fulfillment. Startup adds the nullable column to existing SQLite databases; PostgreSQL schemas must already include it.
- Cart previews include small JPEG thumbnails in this browser's `wraply-cart` storage (up to six photos, at most 320 pixels per side). They survive refresh and are removed with the cart item. The payment payload excludes these thumbnails. A generated-image thumbnail may be shown in checkout, but full-resolution generated artwork is download-only, not an order attachment. Include browser-stored photo previews in your privacy policy.
- Clicking **Generate AI image (paid)** sends all uploaded photos (up to six) as resized, metadata-stripped copies to OpenAI for editing. Cover this separately in your privacy policy. Generated images are returned to the browser, not saved in server storage or the order; customers must download results before leaving the preview. Outputs can alter faces and details and are not guaranteed print-ready.
- Revoke any API credential shared in chat or committed to an example file; provision a new key directly in the private backend environment. Set OpenAI project spending limits as well as `OPENAI_IMAGE_DAILY_CAP`; the application's in-memory limits reset on restart.

## 7. Known limits (by design, for a single-server store)

- In-memory rate limits and per-session locks: run exactly **one** API worker/container, including with PostgreSQL. Add shared coordination before scaling out.
- Photos live in PostgreSQL (`uploads.data`), or on the server disk with SQLite. Watch the database size limit; implement the 4-method `Storage` interface in `backend/storage.py` for object storage (S3/R2/Supabase Storage) when needed.
- Orders confirm by webhook/verify; there is no customer notification email yet (the order page and assistant are the status channels).
