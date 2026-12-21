# CMS API contract

Owner refresh (2026-09-29): `shared.editorial-card.detailBody` is optional localized text (maximum 1,600 characters). Story `ingredients` expose it for expandable narratives; existing records without it remain valid. Menu numeric prices retain VND semantics; zero means included only for package categories/portion notes, otherwise the UI requests a restaurant quote. Media retains its original URL and dimensions, including the supplied 3,840-pixel PDF exports.

Anonymous Public role receives **read-only** access to published **marketing content** after bootstrap
(`provisionPublicContentPermissions`). Content writes stay denied.

**Exception — form intake:** Public may `POST` create on `contact-messages` and `reservation-requests` only
(`provisionPublicFormPermissions`). Public cannot list, read, update, or delete leads.

## Base path

- REST prefix: **`/api/v1`** (`API_REST_PREFIX`, validated at startup).
- Admin remains at `/admin`.
- Do not call unversioned `/api/...` in new clients.

## Locale rules

- Consumers **must** send `locale=vi` or `locale=en`.
- Backend never silently falls back EN → VI.
- Missing localization returns empty list / no document for that locale.
- Public consumers only see **published** entries.
- `documentId` is the stable identity across locales; slugs are localized.

## CORS

Origins must appear in `FRONTEND_URLS` (bare origins). Credentials allowed.

## Public read allowlist

### Single types (`GET /api/v1/<singular>`)

| Resource | Path |
| --- | --- |
| Global setting | `/global-setting` |
| Home page | `/home-page` |
| Menu page | `/menu-page` |
| Campaign page | `/campaign-page` |
| Story page | `/story-page` |
| Experience page | `/experience-page` |
| Space page | `/space-page` |
| Contact page | `/contact-page` |
| Booking page | `/booking-page` |

### Collections (`GET /api/v1/<plural>` and `GET /api/v1/<plural>/:documentId`)

| Resource | Path |
| --- | --- |
| Locations | `/locations` |
| Menu categories | `/menu-categories` |
| Menu items | `/menu-items` |
| Menu packages | `/menu-packages` |
| Campaigns | `/campaigns` |
| Gallery items | `/gallery-items` |

## Explicit populate maps (recommended)

Avoid `populate=*`. Prefer:

### Global setting

```text
populate[logo][populate]=media
populate[openingHours]=true
populate[socialLinks]=true
populate[headerLinks]=true
populate[footerExploreLinks]=true
populate[footerInfoLinks]=true
populate[mainLocation]=true
populate[defaultSeo][populate]=shareImage
```

### Menu item

```text
populate[category]=true
populate[image][populate]=media
```

### Menu package

```text
populate[includedItems]=true
populate[image][populate]=media
populate[seo][populate]=shareImage
```

### Campaign

```text
populate[coverImage][populate]=media
populate[gallery][populate]=media
populate[cta]=true
populate[seo][populate]=shareImage
```

### Home page

```text
populate[hero][populate][backgroundImage][populate]=media
populate[hero][populate][primaryLink]=true
populate[experienceImage][populate]=media
populate[experienceLink]=true
populate[featuredPackage]=true
populate[featuredMenuItems]=true
populate[closingCta][populate]=link
populate[seo][populate]=shareImage
```

### Gallery item

```text
populate[image][populate]=media
populate[location]=true
```

## Example queries

```text
GET /api/v1/global-setting?locale=vi
GET /api/v1/menu-items?locale=vi&filters[slug][$eq]=picanha&populate[category]=true
GET /api/v1/menu-items?locale=en&filters[slug][$eq]=picanha-en&populate[category]=true
GET /api/v1/campaigns?locale=vi&filters[isFeatured][$eq]=true&sort=displayOrder:asc
GET /api/v1/locations?locale=vi&filters[slug][$eq]=salanca-quan-1
```

## Pagination, filters, sort

- Default page size: 25; max: 100 (`config/api.ts`).
- Use Strapi 5 filter / sort / pagination query params.
- Secondary sort on `documentId` is recommended when `displayOrder` ties.

## Media

- With object storage: public URLs use `CDN_URL` origin.
- Editorial images should expose alt via `shared.image.alt`.
- `shared.image` also exposes `focalPointX` / `focalPointY` (0–100, default 50) for responsive crop.
- `mapUrl` on location/global-setting accepts a Google Maps share URL, embed URL, or a single pasted iframe; the CMS persists only a normalized HTTPS URL (never raw HTML).
- `socialLinks[].url` must be HTTPS and match the platform hostname policy (facebook/instagram/tiktok/youtube; `other` = any HTTPS host).

## Errors

Strapi standard error JSON. Do not branch client logic on localized message text.

## Public form intake (contact)

```http
POST /api/v1/contact-messages
Content-Type: application/json

{
  "data": {
    "fullName": "Nguyen Van A",
    "email": "a@example.com",
    "phone": "0901234567",
    "topic": "private_event",
    "message": "Muon dat tiec 30 khach.",
    "sourceLocale": "vi",
    "sourcePath": "/vi/lien-he",
    "website": "",
    "turnstileToken": ""
  }
}
```

| Rule | Detail |
| --- | --- |
| Success | `201` `{ data: { documentId, status: "new" } }` |
| Required | `fullName`, `message`, `sourceLocale` (`vi`\|`en`), and **email or phone** |
| Alias | Body key `locale` accepted as alias for `sourceLocale` (prefer `sourceLocale`) |
| Honeypot | `website` must be empty/absent; non-empty → `400` |
| Turnstile | When `TURNSTILE_SECRET_KEY` is set: require `turnstileToken` or `cf-turnstile-response`; invalid/missing → `400` `CONTACT_TURNSTILE`. When unset, skipped (dev/smoke). Token is request-only (never stored). |
| Rate limit | After successful validation + Turnstile; in-process per client IP; default 5 / 10 min; env `CONTACT_RATE_LIMIT_*`; over → `429` + `Retry-After`, Strapi-shaped `{ error: { name: ApplicationError, details.code: CONTACT_RATE_LIMITED } }`. Client IP = `x-salanca-visitor-ip` when `x-salanca-intake-secret` matches `FORM_INTAKE_SHARED_SECRET`, else the socket IP (`TRUST_PROXY` for reverse proxies) |
| Client `status` / `leadStatus` | Ignored; server forces `leadStatus = new`. The response key stays `status` for compatibility |
| `GET /contact-messages` | Public denied (`401`/`403`) |
| Email notify | **Opt-in:** Resend SMTP + `FORM_NOTIFY_TO` staff alert after create; delivery failure does not change `201` |
| Redis rate limit | **Deferred** |

## Public form intake (reservation)

```http
POST /api/v1/reservation-requests
Content-Type: application/json

{
  "data": {
    "fullName": "Nguyen Van A",
    "phone": "0901234567",
    "email": "a@example.com",
    "preferredDate": "2026-08-20",
    "preferredTime": "19:00",
    "guestCount": 4,
    "occasion": "birthday",
    "note": "Gan cua so neu con",
    "menuSelectionMode": "now",
    "menuPackages": ["pkgDocumentId"],
    "menuItems": ["itemDocumentId"],
    "sourceLocale": "vi",
    "sourcePath": "/vi/dat-ban",
    "website": "",
    "turnstileToken": ""
  }
}
```

| Rule | Detail |
| --- | --- |
| Success | `201` `{ data: { documentId, status: "new", overlapCount, hasOverlap } }` (`hasOverlap` derived, not stored) |
| Required | `fullName`, `phone`, `preferredDate`, `preferredTime`, `guestCount`, `menuSelectionMode`, `sourceLocale` |
| `menuSelectionMode` | `later` (no menu ids) or `now` (at least one package or item documentId, published+active) |
| Soft overlap | Same date+time with status `new`\|`read`\|`confirmed` → store `overlapCount` via DB count; **does not reject** |
| Guest receipt | When SMTP is configured and `email` is set, a "request received, not yet confirmed" email is sent after the 201 in the `sourceLocale` language. Never affects the response |
| Guest confirmed email | When staff move a request to `confirmed` through `POST /reservation-inbox/:documentId/status` from `new` or `read` (NULL counts as `new`), SMTP is configured and `email` is set, a "table confirmed" email is sent in the `sourceLocale` language. Setting `confirmed` again or restoring it from `no_show` does not resend; editing `leadStatus` in the Content Manager edit view does not send. Never affects the status response |
| Rate limit | After successful validation + Turnstile; in-process per client IP; default 5 / 10 min; env `RESERVATION_RATE_LIMIT_*`; over → `429` Strapi-shaped `{ error: { name: ApplicationError, details.code: RESERVATION_RATE_LIMITED } }`. Client IP = `x-salanca-visitor-ip` when `x-salanca-intake-secret` matches `FORM_INTAKE_SHARED_SECRET`, else the socket IP (`TRUST_PROXY` for reverse proxies) |
| Honeypot | `website` empty/absent; non-empty → `400` (does not consume rate limit) |
| Turnstile | When `TURNSTILE_SECRET_KEY` is set: require token before rate limit; fail → `400` `RESERVATION_TURNSTILE` (does not consume rate limit). When unset, skipped. |
| Client `status` / `leadStatus` | Ignored; server forces `leadStatus = new`. The response key stays `status` for compatibility |
| `GET /reservation-requests` | Public denied (`401`/`403`) |
| Email notify | **Opt-in:** same Resend + `FORM_NOTIFY_TO` as contact; failure does not change `201` |
| Redis RL | **Deferred** |

## Security

| Action | Public |
| --- | --- |
| `find` / `findOne` on content allowlist | Yes (published only) |
| `create` / `update` / `delete` on marketing content | No |
| `create` on `contact-messages` | Yes (validated intake) |
| `find` / `update` / `delete` on `contact-messages` | No |
| `create` on `reservation-requests` | Yes (validated intake + soft overlap + IP rate limit) |
| `find` / `update` / `delete` on `reservation-requests` | No |
| Auth register/login | Users & Permissions defaults (not product end-user flows yet) |

## Signed CMS webhooks (optional)

When both `CMS_WEBHOOK_URL` and `CMS_WEBHOOK_SECRET` are set, publish/unpublish of public content types POSTs:

```json
{
  "uid": "api::home-page.home-page",
  "locale": "vi",
  "documentId": "…",
  "event": "entry.publish"
}
```

Header: `x-cms-signature: sha256=<hmac-sha256-hex-of-raw-body>`.  
Delivery is fire-and-forget (does not block publish) and never rolls back the CMS write. Each attempt times out after 10 s. Network errors, timeouts, `429` and `5xx` are retried after 2 s, 10 s and 30 s (4 attempts in total); any other `4xx` (bad signature or payload) is logged as an error and not retried. A final failure is logged at error level with the uid and locale. The receiver has no replay window, so resending the same signed body is safe. FE verifies the signature before revalidating.

## Cache expectations (for future FE)

- Published content is cacheable at the edge with short TTL or tag revalidation.
- Prefer signed CMS webhooks above for on-publish revalidation.

## Verification

```powershell
npm run seed:production
npm run smoke:api
```

## Native menu, 2026-10-01

`menu-page.priceNote` is an optional localized string (255 characters maximum),
returned by the existing read API. Edit the tax/service sentence here; publish
VI and EN independently. FE renders native HTML from menu-package, menu-category
and menu-item, including CMS images and displayOrder. Takeaway contact uses
global-setting hotline. Blank priceNote is omitted. No permissions are expanded.

Use `node scripts/seed-production-content.mjs` for the complete approved release.
It validates schema/media, blocks unpublished edits and records recovery content.
Optional `--preview` inspects without writes.
The Rodizio, origin and experience photos are separate image components, not
whole PDF pages.

### Experience cut artwork restoration (2026-10-03)
Experience consumers populate `flavorCards.image.media`; nonempty flavorCards take precedence over flavorItems for the display grid. Documents lacking flavorCards continue to render related menu items. Both locales are explicitly queried. The page image is independent of menu-item media.
Homepage hero artwork: request `populate[hero][populate][decorativeImage][populate]=media` alongside `backgroundImage` to retrieve the CMS-editable original frame.
