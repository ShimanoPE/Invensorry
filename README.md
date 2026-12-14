# Invensorry

Use Node 26 and run `npm ci`. Configure server variables in the local ignored `.env` or in your deployment environment. Run `npm run dev` and open http://localhost:3000. The first page load creates or updates inventory tables. Use a pooled PostgreSQL connection compatible with @vercel/postgres.

| Variable | Purpose |
| --- | --- |
| POSTGRES_URL | Pooled connection with schema migration privileges |
| DEVELOPER_PIN | Required to unlock Developer and change settings |
| INITIAL_ADMIN_PIN | Four digits used until a developer saves a new admin PIN |
| POWER_AUTOMATE_URL | Optional signed HTTP trigger URL. A URL saved in Developer takes precedence. |
| POWER_AUTOMATE_DATA_TOKEN | Optional token to restrict incoming requests to the existing inventory and orders feed |

Keep credentials outside Git. Use HTTPS. Changing the admin PIN revokes existing sessions. Sessions expire after eight hours. The inventory list and low-stock reporting are available in User mode. Orders, supplier contacts and price reference screens and their APIs require admin access.

**Existing Power Automate feed** — The separate `GET /api/power-automate/data` integration returns inventory and orders, including costs. For compatibility it allows anonymous reads when `POWER_AUTOMATE_DATA_TOKEN` is unset. Before exposing this deployment publicly, set a private random value for that variable and configure any existing scheduled flow to send `Authorization: Bearer <value>`. A signed-in admin session can also access this feed. The outbound HTTP trigger uses its own signed URL.

## Notifications

In Developer, enter the signed URL from a Power Automate HTTP request trigger on a logic.azure.com or api.powerplatform.com subdomain. Add an optional recipient, save and reopen Developer to test. Use the following example to generate the trigger schema. The flow handles delivery, including any recipient defaults when to is empty.

```json
{
  "event": "low-stock",
  "to": "inventory@example.com",
  "adminName": "Admin",
  "subject": "Low stock: Bearing",
  "html": "<h2>Low stock</h2><p>MEC-001 — Bearing</p>",
  "items": [{"id":"MEC-001","name":"Bearing","category":"Mechanical","status":"Low Stock"}]
}
```

Events are low-stock, manual, weekly and test. Tests send an empty items array. An HTTP 2xx confirms acceptance. The weekly check requires a visible app tab during Monday's 8 AM hour in Kuala Lumpur. For unattended scheduling, a separate scheduled flow can read GET /api/power-automate/data.

## Inventory

Use Admin → Settings → Add Items, one name per line. Order records a pending purchase with a required supplier. A blank cost preserves the prior reference. An explicit zero updates it. Restock completes pending orders. Prices shows the latest price per item and supplier.

The database assigns item numbers. Duplicate names are skipped after trimming and ignoring case. Numbers can have gaps. New IDs start above the largest numeric suffix in existing items, orders and prices. Already deleted IDs with no remaining records cannot be recovered during migration.

Deleting a pending order cancels it and restores the prior stock state. For older orders without a stored previous state the fallback is Low Stock. Cancelling leaves supplier price references intact. Complete or cancel pending orders before deleting an item. The order history lists all purchases and charts use the most recent year.

## Checks

- `npm run lint` checks TypeScript and `npm run build` creates the production build.
- `npm test` exercises database migrations and API behavior.
- Install the headless browser once with `npx playwright install chromium --only-shell`. Run `npm run test:browser` for a production build and desktop and mobile browser tests.

Both test suites use in-memory PGlite and simulate outbound Power Automate requests. They do not need a live database or an HTTP trigger.
