import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import { sql } from '@vercel/postgres';
import path from 'path';
import dotenv from 'dotenv';
import { randomBytes, createHash, randomUUID, scrypt } from 'node:crypto';

import { promisify } from 'node:util';
const deriveKey = promisify(scrypt);
dotenv.config();

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer);

const PORT = Number(process.env.PORT || 3000);

app.use(express.json());

// Limit PIN attempts separately from inventory operations and successful saves.
const limits = new Map<string, { count: number; until: number }>();
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') return next();
  const route = req.path.toLowerCase().replace(/\/+$/, '');
  if (!['/login', '/developer', '/send-report'].includes(route)) return next();
  const now = Date.now();
  for (const [key, bucket] of limits) if (bucket.until <= now) limits.delete(key);
  const key = req.ip + route;
  const bucket = limits.get(key) ?? { count: 0, until: now + 10000 };
  if (bucket.count >= 5)
    return res.status(429).json({ error: 'Too many attempts. Try again in 10 seconds.' });
  bucket.count++;
  limits.set(key, bucket);
  res.on('finish', () => {
    if (res.statusCode < 400 && route !== '/send-report') bucket.count--;
  });
  next();
});

// Middleware to check for database connection
const checkDb = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (
    !process.env.POSTGRES_URL &&
    req.path.startsWith('/api/') &&
    req.path !== '/api/health' &&
    req.path !== '/api/init-db'
  ) {
    return res.status(503).json({ error: 'Database not configured. Please set POSTGRES_URL in Secrets.' });
  }
  next();
};

app.use(checkDb);

// Health check
app.get('/api/health', async (req, res) => {
  const hasPostgres = !!process.env.POSTGRES_URL;
  const isDeprecatedSsl = process.env.POSTGRES_URL?.includes('sslmode=require') || false;
  res.json({
    status: 'ok',
    config: {
      postgres: hasPostgres,
      isDeprecatedSsl,
    },
    isDeprecatedSsl,
  });
});

// Run migrations atomically, once per instance. Another instance can start at the same time.
let initialized: Promise<unknown> | undefined;
async function initialize() {
  await sql`DO $migration$
    DECLARE last_number bigint;
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('invensorry-schema'));
      CREATE TABLE IF NOT EXISTS inv_price_reference (
        "itemId" varchar(255) NOT NULL, "supplierName" varchar(255) NOT NULL,
        price numeric NOT NULL, PRIMARY KEY ("itemId","supplierName")
      );
      CREATE TABLE IF NOT EXISTS inv_items (
        id varchar(255) PRIMARY KEY, name varchar(255) NOT NULL,
        category varchar(255) NOT NULL, status varchar(50) NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inv_settings (key varchar(255) PRIMARY KEY, value text NOT NULL);
      CREATE TABLE IF NOT EXISTS inv_orders (
        id varchar(255) PRIMARY KEY, "itemName" varchar(255) NOT NULL,
        "itemId" varchar(255) NOT NULL, date varchar(255) NOT NULL, status varchar(50) NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inv_suppliers (
        id varchar(255) PRIMARY KEY, name varchar(255) NOT NULL, email varchar(255) NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inv_sessions (token text PRIMARY KEY, expires timestamptz NOT NULL);
      IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema=current_schema()
        AND table_name='inv_settings' AND column_name='value' AND data_type <> 'text') THEN
        ALTER TABLE inv_settings ALTER COLUMN value TYPE TEXT;
      END IF;
      ALTER TABLE inv_orders ADD COLUMN IF NOT EXISTS "supplierName" text,
        ADD COLUMN IF NOT EXISTS cost numeric, ADD COLUMN IF NOT EXISTS "previousStatus" text;
      ALTER TABLE inv_price_reference ADD COLUMN IF NOT EXISTS updated timestamptz DEFAULT now();

      ALTER TABLE inv_sessions ADD COLUMN IF NOT EXISTS "adminName" text, ADD COLUMN IF NOT EXISTS revision text;
      ALTER TABLE inv_orders ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS "orderedBy" text, ADD COLUMN IF NOT EXISTS "restockedBy" text,
        ADD COLUMN IF NOT EXISTS "restockedAt" timestamptz;
      ALTER TABLE inv_price_reference ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1;
      -- Leave legacy names intact, even when an existing installation contains duplicates.
      ALTER TABLE inv_items ADD COLUMN IF NOT EXISTS name_key text UNIQUE;
      IF to_regclass('inv_item_number') IS NULL THEN
        SELECT COALESCE(MAX(substring(id from '-([0-9]{1,17})$')::bigint),0) INTO last_number
        FROM (SELECT id FROM inv_items UNION ALL SELECT "itemId" FROM inv_orders
              UNION ALL SELECT "itemId" FROM inv_price_reference) ids;
        CREATE SEQUENCE inv_item_number;
        PERFORM setval('inv_item_number', last_number + 1, false);
      END IF;
    END
  $migration$`;
}

app.post('/api/init-db', async (_req, res) => {
  if (!process.env.POSTGRES_URL)
    return res.status(503).json({ error: 'Database not configured. Set POSTGRES_URL on the server.' });
  try {
    await (initialized ??= initialize());
    res.json({ realtime: !process.env.VERCEL });
  } catch (error) {
    initialized = undefined;
    console.error('Database initialization failed', error);
    res
      .status(500)
      .json({ error: 'Database initialization failed. Check the pooled connection and schema permissions.' });
  }
});

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
async function settings() {
  const { rows } = await sql`SELECT key, value FROM inv_settings`;
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, string>;
}

type Account = { id: string; name: string; hash: string };
function additional(cfg: Record<string, string>): Account[] {
  return JSON.parse(cfg.extraAdmins || '[]');
}
async function matches(pin: string, encoded?: string) {
  if (!encoded) return pin === process.env.INITIAL_ADMIN_PIN;
  const [salt, hash] = encoded.split(':');
  return ((await deriveKey(pin, salt, 32)) as Buffer).toString('hex') === hash;
}
app.post('/api/login', async (req, res) => {
  try {
    const { pin } = req.body;
    const cfg = await settings();
    let adminName = '';
    if (typeof pin === 'string' && /^\d{4}$/.test(pin)) {
      if (await matches(pin, cfg.adminHash)) adminName = cfg.adminName || 'Admin';
      else
        for (const account of additional(cfg)) {
          if (await matches(pin, account.hash)) {
            adminName = account.name;
            break;
          }
        }
    }
    if (!adminName)
      return res.status(401).json({ error: 'Incorrect admin PIN or initial PIN not configured.' });
    const token = randomBytes(32).toString('hex');
    await sql`DELETE FROM inv_sessions WHERE expires <= now()`;
    await sql`INSERT INTO inv_sessions (token,expires,"adminName",revision) VALUES (${digest(token)}, now() + interval '8 hours',${adminName},${cfg.revision ?? null})`;
    res.json({ token, adminName: adminName || 'Admin' });
  } catch {
    res.status(500).json({ error: 'Admin login failed.' });
  }
});

function validFlow(url: string) {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      /\.(logic\.azure\.com|api\.powerplatform\.com)$/.test(u.hostname) &&
      u.pathname.includes('/triggers/')
    );
  } catch {
    return false;
  }
}

app.post('/api/developer', async (req, res) => {
  try {
    const { pin, adminName, adminPin, adminEmail, action } = req.body;
    const flowUrl = typeof req.body.flowUrl === 'string' ? req.body.flowUrl.trim() : '';
    if (!process.env.DEVELOPER_PIN || pin !== process.env.DEVELOPER_PIN)
      return res.status(403).json({ error: 'Invalid developer PIN or DEVELOPER_PIN not configured.' });
    if (!['save', 'unlock', 'test'].includes(action))
      return res.status(400).json({ error: 'Unknown developer action.' });
    let reset = false;
    if (action === 'save') {
      if (
        typeof adminName !== 'string' ||
        !adminName.trim() ||
        adminName.length > 60 ||
        typeof adminEmail !== 'string' ||
        (adminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) ||
        (adminPin && (typeof adminPin !== 'string' || !/^\d{4}$/.test(adminPin)))
      )
        return res.status(400).json({ error: 'Check the name, email and four-digit admin PIN.' });
      if (flowUrl && !validFlow(flowUrl))
        return res.status(400).json({ error: 'Enter a Microsoft Power Automate HTTPS trigger URL.' });
      const changes: Record<string, string> = { adminName: adminName.trim(), adminEmail };
      if (flowUrl) changes.flowUrl = flowUrl;
      const old = await settings();
      const previous = additional(old);
      const requested = req.body.admins === undefined ? previous : req.body.admins;
      if (!Array.isArray(requested)) return res.status(400).json({ error: 'Invalid admin list.' });
      const names = new Set([changes.adminName.toLowerCase()]);
      const admins: Account[] = [];
      const changedPins = new Map<string, string>();
      if (adminPin) changedPins.set('primary', adminPin);
      for (const entry of requested) {
        const existing = previous.find((a) => a.id === entry?.id);
        const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
        if (
          !name ||
          name.length > 60 ||
          names.has(name.toLowerCase()) ||
          (entry.id && (!existing || admins.some((a) => a.id === entry.id))) ||
          ((!existing || entry.pin) && (typeof entry.pin !== 'string' || !/^\d{4}$/.test(entry.pin)))
        )
          return res.status(400).json({ error: 'Use unique names and a four-digit PIN for each new admin.' });
        names.add(name.toLowerCase());
        const id = existing?.id || randomUUID();
        if (entry.pin) changedPins.set(id, entry.pin);
        admins.push({ id, name, hash: existing?.hash || '' });
      }
      const accounts = [{ id: 'primary', hash: old.adminHash }, ...admins];
      for (const [id, value] of changedPins) {
        for (const other of accounts) {
          if (
            other.id !== id &&
            (changedPins.has(other.id)
              ? changedPins.get(other.id) === value
              : await matches(value, other.hash))
          )
            return res.status(400).json({ error: 'Each admin needs a different PIN.' });
        }
        const salt = randomBytes(16).toString('hex');
        accounts.find((a) => a.id === id)!.hash =
          salt + ':' + ((await deriveKey(value, salt, 32)) as Buffer).toString('hex');
      }
      if (adminPin) changes.adminHash = accounts[0].hash;
      changes.extraAdmins = JSON.stringify(admins);
      reset =
        !!adminPin ||
        changes.adminName !== (old.adminName || 'Admin') ||
        changes.extraAdmins !== JSON.stringify(previous);
      if (reset) changes.revision = randomUUID();
      await sql`WITH revoked AS (DELETE FROM inv_sessions WHERE ${reset}::boolean)
        INSERT INTO inv_settings (key,value) SELECT key,value FROM jsonb_each_text(${JSON.stringify(changes)}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value=excluded.value`;
    }
    if (action === 'test') {
      try {
        await notify('test', []);
      } catch (error) {
        return res.status(502).json({
          error:
            error instanceof FlowError
              ? error.message
              : 'Could not reach Power Automate. Check the saved URL and try again.',
        });
      }
    }
    const cfg = await settings();
    res.json({
      adminName: cfg.adminName || 'Admin',
      reset,
      admins: additional(cfg).map(({ id, name }) => ({ id, name })),
      adminEmail: cfg.adminEmail || '',
      configured: !!(cfg.flowUrl || process.env.POWER_AUTOMATE_URL),
    });
  } catch {
    res.status(502).json({ error: 'Developer request failed. Check database, recipient and flow settings.' });
  }
});

class FlowError extends Error {}
async function notify(event: string, items: Record<string, any>[]) {
  const cfg = await settings();
  const url = cfg.flowUrl || process.env.POWER_AUTOMATE_URL;
  if (!url || !validFlow(url)) throw new FlowError('Configure the Power Automate URL in Developer first.');
  const subject =
    event === 'test'
      ? 'Inventory test'
      : event === 'weekly'
        ? 'Weekly low stock report'
        : event === 'low-stock'
          ? 'Low stock: ' + items[0].name
          : 'Low stock report';
  const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const html =
    '<h2>' +
    escape(subject) +
    '</h2>' +
    items.map((i) => '<p>' + escape(i.id + ' — ' + i.name) + '</p>').join('');
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event,
      to: cfg.adminEmail || '',
      adminName: cfg.adminName || 'Admin',
      subject,
      html,
      items,
    }),
  });
  await response.body?.cancel();
  if (!response.ok)
    throw new FlowError(
      'Power Automate returned HTTP ' +
        response.status +
        '. Check the trigger and its authentication settings.',
    );
}

app.get('/api/inventory', async (_req, res) => {
  try {
    res.json((await sql`SELECT id,name,category,status FROM inv_items ORDER BY id`).rows);
  } catch {
    res.status(500).json({ error: 'Failed to fetch inventory' });
  }
});

app.post('/api/inventory', async (req, res, next) => {
  if (req.body.status !== 'Low Stock') return next();
  try {
    const { rows } =
      await sql`UPDATE inv_items SET status='Low Stock' WHERE id=${req.body.id} AND status='Normal' RETURNING id,name,category,status`;
    if (!rows.length) return res.status(409).json({ error: 'Stock status changed. Refresh inventory.' });
    io.emit('inventory-updated');
    const notified = await notify('low-stock', rows).then(
      () => true,
      () => false,
    );
    res.json({ notified });
  } catch {
    res.status(500).json({ error: 'Could not save low stock report.' });
  }
});

app.use('/api', async (req, res, next) => {
  if (req.method === 'POST' && req.path === '/send-report' && req.body?.event === 'weekly') return next();
  if (req.method === 'GET' && req.path.startsWith('/quick-report/')) return next();
  // Preserve the existing read integration. A configured bearer token restricts it to the flow and admins.
  if (req.method === 'GET' && req.path === '/power-automate/data') {
    const key = process.env.POWER_AUTOMATE_DATA_TOKEN;
    if (!key || req.get('Authorization') === 'Bearer ' + key) return next();
  }
  try {
    if (!req.get('Authorization')) return res.status(401).json({ error: 'Admin login required.' });
    const token = digest(req.get('Authorization')!);
    const { rows } =
      await sql`SELECT token,"adminName" FROM inv_sessions WHERE token=${token} AND expires>now()
      AND revision IS NOT DISTINCT FROM (SELECT value FROM inv_settings WHERE key='revision')`;
    if (!rows.length) return res.status(401).json({ error: 'Sign in as admin again.' });
    res.locals.actor = rows[0].adminName || 'Admin';
    if (req.path === '/logout') {
      await sql`DELETE FROM inv_sessions WHERE token=${token}`;
      return res.json({ ok: true });
    }
    next();
  } catch {
    res.status(500).json({ error: 'Session check failed.' });
  }
});

function validQuantity(n: number) {
  return Number.isInteger(n) && n > 0 && n <= 2147483647;
}

app.post(['/api/inventory', '/api/inventory/bulk-restock'], async (req, res) => {
  try {
    const entries = req.body.status === 'Normal' ? [req.body] : req.body.items;
    if (
      !Array.isArray(entries) ||
      !entries.length ||
      new Set(entries.map((e) => e?.id)).size !== entries.length ||
      entries.some(
        (e) =>
          typeof e?.id !== 'string' ||
          !['Ordering', 'Low Stock'].includes(e.expectedStatus) ||
          (e.quantity !== undefined && !validQuantity(e.quantity)) ||
          (e.cost != null && !validMoney(e.cost)) ||
          (e.supplierName != null &&
            (typeof e.supplierName !== 'string' || e.supplierName.trim().length > 255)),
      )
    )
      return res
        .status(400)
        .json({ error: 'Check selected items, whole piece counts and non-negative totals (two decimals).' });
    const input = entries.map((e) => ({
      id: e.id,
      expected: e.expectedStatus,
      pending: e.orderId || null,
      receipt: randomUUID(),
      supplier: e.supplierName?.trim() || null,
      qty: e.quantity,
      total: e.cost,
    }));
    const actor = res.locals.actor;
    const { rows } = await sql`WITH requested AS (
    SELECT * FROM jsonb_to_recordset(${JSON.stringify(input)}::jsonb)
      AS x(id text,expected text,pending text,receipt text,supplier text,qty integer,total numeric)
  ), eligible AS (
    SELECT i.name,r.* FROM requested r JOIN inv_items i ON i.id=r.id AND i.status=r.expected
    WHERE (SELECT array_agg(o.id::text) FROM inv_orders o WHERE o."itemId"=i.id AND o.status='Pending')
      IS NOT DISTINCT FROM CASE WHEN r.pending IS NOT NULL THEN ARRAY[r.pending] END
    ORDER BY i.id FOR UPDATE OF i
  ), received AS (
    UPDATE inv_items i SET status='Normal' FROM eligible e
    WHERE i.id=e.id AND (SELECT count(*) FROM eligible)=${entries.length}
    RETURNING e.*
  ), completed AS (
    UPDATE inv_orders o SET status='Completed',"restockedAt"=now(),"restockedBy"=${actor},
      quantity=coalesce(r.qty,o.quantity), cost=coalesce(r.total,o.cost),"supplierName"=coalesce(r.supplier,o."supplierName")
    FROM received r WHERE o.id=r.pending AND o.status='Pending' RETURNING o.*
  ), direct AS (
    INSERT INTO inv_orders(id,"itemId","itemName",date,status,"supplierName",cost,quantity,"restockedAt","restockedBy")
    SELECT receipt,id,name,${new Date().toISOString()},'Completed',supplier,total,coalesce(qty,1),now(),${actor}
    FROM received WHERE pending IS NULL RETURNING *
  ), purchases AS (SELECT * FROM completed UNION ALL SELECT * FROM direct),
  prices AS (
    INSERT INTO inv_price_reference("itemId","supplierName",price,quantity)
    SELECT p."itemId",p."supplierName",p.cost,p.quantity FROM purchases p JOIN received r ON r.id=p."itemId"
    WHERE r.total IS NOT NULL AND p."supplierName" IS NOT NULL
    ON CONFLICT ("itemId","supplierName") DO UPDATE SET price=excluded.price,quantity=excluded.quantity,updated=now()
  ) SELECT id FROM purchases`;
    if (!rows.length)
      return res.status(409).json({ error: 'Stock changed. Refresh and reselect items before restocking.' });
    io.emit('inventory-updated');
    res.json({ ok: true, count: rows.length });
  } catch (error) {
    console.error('Restock failed', error);
    res.status(500).json({ error: 'Restock failed.' });
  }
});

function deletionIds(req: express.Request): string[] {
  const ids = req.params.id ? [req.params.id] : req.body.ids;
  return Array.isArray(ids) && ids.every((id) => typeof id === 'string' && !!id)
    ? [...new Set<string>(ids)]
    : [];
}

async function deleteItems(req: express.Request, res: express.Response) {
  const ids = deletionIds(req);
  if (!ids.length) return res.status(400).json({ error: 'Select items to delete.' });
  try {
    const { rows } = await sql`WITH chosen AS (
      SELECT id,status FROM inv_items WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
      ORDER BY id FOR UPDATE
    )
    DELETE FROM inv_items WHERE id IN (SELECT id FROM chosen)
      AND (SELECT count(*) FROM chosen)=${ids.length}
      AND NOT EXISTS (SELECT FROM chosen WHERE status='Ordering')
      AND NOT EXISTS (SELECT FROM inv_orders WHERE status='Pending' AND "itemId" IN (SELECT id FROM chosen))
      RETURNING id`;
    if (!rows.length)
      return res.status(409).json({
        error:
          'Nothing deleted. Check for missing items or pending orders. Complete or cancel pending orders first.',
      });
    io.emit('inventory-updated');
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete items.' });
  }
}

app.delete('/api/inventory/:id', deleteItems);
app.post('/api/inventory/bulk-delete', deleteItems);

const prefixes = { Mechanical: 'MEC', Pneumatic: 'PNE', Electrical: 'ELE' } as const;
app.post('/api/inventory/bulk-add', async (req, res) => {
  const items = req.body.items;
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.some(
      (i) =>
        typeof i?.name !== 'string' ||
        !i.name.trim() ||
        i.name.trim().length > 255 ||
        !Object.hasOwn(prefixes, i.category),
    )
  )
    return res
      .status(400)
      .json({ error: 'Each item needs a valid category and a name of 1–255 characters.' });
  const batch = items.map((i) => ({
    name: i.name.trim(),
    category: i.category,
    prefix: prefixes[i.category as keyof typeof prefixes],
  }));
  try {
    // Let PostgreSQL assign durable QR numbers, even for concurrent clients or deleted items.
    const { rows } = await sql`WITH numbered AS (
      SELECT i.*,nextval('inv_item_number')::text AS n
      FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) i(name text,category text,prefix text)
      WHERE NOT EXISTS (SELECT FROM inv_items old WHERE lower(trim(old.name))=lower(i.name))
    )
    INSERT INTO inv_items (id,name,name_key,status,category)
      SELECT prefix || '-' || lpad(n,greatest(3,length(n)),'0'),name,lower(name),'Normal',category FROM numbered
      ON CONFLICT (name_key) DO NOTHING RETURNING id,name,status,category`;
    if (rows.length) io.emit('inventory-updated');
    res.json({ items: rows, skipped: items.length - rows.length });
  } catch (error) {
    console.error('Could not add items', error);
    res.status(500).json({ error: 'Failed to add items.' });
  }
});

// Quick Report Endpoint (Fast QR Scan)
app.get('/api/quick-report/:id', async (req, res) => {
  try {
    const { id } = req.params;
    res.redirect(`/?scan=${encodeURIComponent(id)}`);
  } catch (error) {
    console.error('Quick report error:', error);
    res.status(500).send('An error occurred.');
  }
});

// Get orders
app.get('/api/orders', async (req, res) => {
  try {
    const { rows } = await sql`SELECT * FROM inv_orders ORDER BY date DESC`;
    res.json(rows);
  } catch (error) {
    console.error('Error fetching orders:', error);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// API for Power Automate to retrieve inventory and orders
app.get('/api/power-automate/data', async (req, res) => {
  try {
    const { rows: inventory } = await sql`SELECT id,name,category,status FROM inv_items`;
    const { rows: orders } =
      await sql`SELECT id,"itemName","itemId",date,status,"supplierName",cost,quantity FROM inv_orders ORDER BY date DESC`;
    res.json({ inventory, orders });
  } catch (error) {
    console.error('Error fetching data for Power Automate:', error);
    res.status(500).json({ error: 'Failed to fetch data' });
  }
});

// Cancelling the last pending order restores the original stock state. Legacy rows default to Low Stock.
async function deleteOrders(req: express.Request, res: express.Response) {
  const ids = deletionIds(req);
  if (!ids.length) return res.status(400).json({ error: 'Select orders to delete.' });
  try {
    const { rows } = await sql`WITH chosen AS (
      SELECT id FROM inv_orders WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)) ORDER BY id FOR UPDATE
    ), removed AS (
      DELETE FROM inv_orders WHERE id IN (SELECT id FROM chosen) AND (SELECT count(*) FROM chosen)=${ids.length}
      RETURNING "itemId",status,"previousStatus"
    ), restored AS (
      UPDATE inv_items i SET status=COALESCE(r."previousStatus",'Low Stock')
      FROM removed r WHERE i.id=r."itemId" AND r.status='Pending' AND i.status='Ordering'
        AND NOT EXISTS (SELECT FROM inv_orders o WHERE o."itemId"=i.id AND o.status='Pending' AND o.id NOT IN (SELECT id FROM chosen))
    ) SELECT * FROM removed`;
    if (!rows.length)
      return res.status(409).json({ error: 'The selection changed. Check the latest orders.' });
    io.emit('inventory-updated');
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete orders.' });
  }
}
app.delete('/api/orders/:id', deleteOrders);
app.post('/api/orders/bulk-delete', deleteOrders);

function validMoney(value: unknown) {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    Number.isSafeInteger(Math.round(value * 100)) &&
    Number(value.toFixed(2)) === value
  );
}

app.post('/api/orders', async (req, res) => {
  const { itemId, supplierName, cost, expectedStatus, quantity = 1 } = req.body;
  if (
    typeof supplierName !== 'string' ||
    !supplierName.trim() ||
    supplierName.trim().length > 255 ||
    !validQuantity(quantity) ||
    (cost != null && !validMoney(cost))
  )
    return res
      .status(400)
      .json({
        error:
          'Enter a supplier, a positive whole quantity and optionally a non-negative total with up to two decimals.',
      });
  try {
    const { rows } = await sql`WITH previous AS (
      SELECT id,status FROM inv_items WHERE id=${itemId} AND status IN ('Normal','Low Stock')
        AND status=coalesce(${expectedStatus ?? null}::text,status) FOR UPDATE
    ), changed AS (
      UPDATE inv_items i SET status='Ordering' FROM previous p WHERE i.id=p.id RETURNING i.id,i.name,p.status
    ), purchase AS (
      INSERT INTO inv_orders (id,"itemName","itemId",date,status,"supplierName",cost,"previousStatus",quantity,"orderedBy")
      SELECT ${randomUUID()},name,id,${new Date().toISOString()},'Pending',${supplierName.trim()},${cost ?? null},status,${quantity},${res.locals.actor} FROM changed RETURNING *
    ), reference AS (
      INSERT INTO inv_price_reference ("itemId","supplierName",price,quantity)
      SELECT "itemId","supplierName",cost,quantity FROM purchase WHERE cost IS NOT NULL
      ON CONFLICT ("itemId","supplierName") DO UPDATE SET price=excluded.price, quantity=excluded.quantity, updated=now()
    ) SELECT * FROM purchase`;
    if (!rows.length)
      return res
        .status(409)
        .json({ error: 'Stock changed. Check the latest status before placing the order.' });
    io.emit('inventory-updated');
    res.json(rows[0]);
  } catch (error) {
    console.error('Error adding order:', error);
    res.status(500).json({ error: 'Failed to add order' });
  }
});

app.post('/api/send-report', async (req, res) => {
  try {
    const weekly = req.body.event === 'weekly';
    const { rows } = await sql`SELECT id,name,category,status FROM inv_items WHERE status='Low Stock'`;
    if (!rows.length) return res.json({ sent: false, items: [] });
    if (weekly) {
      const now = new Date();
      // Only allow browser-triggered weekly reports in the deployment's local Monday window.
      const local = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kuala_Lumpur',
        weekday: 'short',
        hour: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(now);
      if (
        !local.some((p) => p.type === 'weekday' && p.value === 'Mon') ||
        !local.some((p) => p.type === 'hour' && p.value === '08')
      )
        return res.json({ sent: false });
      const claim = await sql`INSERT INTO inv_settings (key,value) VALUES ('weekly',current_date::text)
        ON CONFLICT (key) DO UPDATE SET value=excluded.value WHERE inv_settings.value <> excluded.value RETURNING key`;
      if (!claim.rows.length) return res.json({ sent: false });
    }
    try {
      await notify(weekly ? 'weekly' : 'manual', rows);
    } catch (error) {
      if (weekly) {
        await sql`DELETE FROM inv_settings WHERE key='weekly' AND value=current_date::text`;
        throw error;
      }
      return res
        .status(502)
        .json({ error: 'Power Automate notification failed. Check Developer settings.', items: rows });
    }
    res.json(weekly ? { sent: true } : { sent: true, items: rows });
  } catch {
    res.status(502).json({ error: 'Power Automate notification failed. Check Developer settings.' });
  }
});

// Price Reference API
app.get('/api/price-reference', async (req, res) => {
  try {
    const { rows } = await sql`SELECT * FROM inv_price_reference ORDER BY updated DESC`;
    res.json(rows);
  } catch (error) {
    console.error('Error fetching all price references:', error);
    res.status(500).json({ error: 'Failed to fetch all price references' });
  }
});

// Supplier API
app.get('/api/suppliers', async (req, res) => {
  try {
    const { rows } = await sql`SELECT * FROM inv_suppliers`;
    res.json(rows);
  } catch (error) {
    console.error('Error fetching suppliers:', error);
    res.status(500).json({ error: 'Failed to fetch suppliers' });
  }
});

app.post('/api/suppliers', async (req, res) => {
  try {
    const { name, email } = req.body;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 255 ||
      typeof email !== 'string' ||
      email.length > 255 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )
      return res.status(400).json({ error: 'Enter a supplier name and email address.' });
    const id = req.body.id || randomUUID();
    await sql`
      INSERT INTO inv_suppliers (id, name, email)
      VALUES (${id}, ${name.trim()}, ${email})
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        email = EXCLUDED.email;
    `;
    io.emit('inventory-updated');
    res.json({ message: 'Supplier saved successfully' });
  } catch (error) {
    console.error('Error saving supplier:', error);
    res.status(500).json({ error: 'Failed to save supplier' });
  }
});

app.delete('/api/suppliers/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await sql`DELETE FROM inv_suppliers WHERE id = ${id}`;
    io.emit('inventory-updated');
    res.json({ message: 'Supplier deleted successfully' });
  } catch (error) {
    console.error('Error deleting supplier:', error);
    res.status(500).json({ error: 'Failed to delete supplier' });
  }
});

app.get('/api/price-reference/:itemId', async (req, res) => {
  try {
    const { itemId } = req.params;
    const { rows } =
      await sql`SELECT * FROM inv_price_reference WHERE "itemId" = ${itemId} ORDER BY updated DESC`;
    res.json(rows);
  } catch (error) {
    console.error('Error fetching price references:', error);
    res.status(500).json({ error: 'Failed to fetch price references' });
  }
});

app.post('/api/price-reference', async (req, res) => {
  try {
    const { itemId, supplierName, price, quantity = 1 } = req.body;
    if (
      typeof supplierName !== 'string' ||
      !supplierName.trim() ||
      supplierName.trim().length > 255 ||
      !validQuantity(quantity) ||
      !validMoney(price)
    )
      return res
        .status(400)
        .json({
          error:
            'Enter a supplier, a positive whole quantity and a non-negative total with up to two decimals.',
        });
    const { rows } = await sql`INSERT INTO inv_price_reference ("itemId","supplierName",price,quantity)
      SELECT id,${supplierName.trim()},${price},${quantity} FROM inv_items WHERE id=${itemId}
      ON CONFLICT ("itemId","supplierName") DO UPDATE SET price=excluded.price, quantity=excluded.quantity, updated=now() RETURNING "itemId"`;
    if (!rows.length) return res.status(409).json({ error: 'Item no longer exists.' });
    io.emit('inventory-updated');
    res.json({ message: 'Price reference saved successfully' });
  } catch (error) {
    console.error('Error saving price reference:', error);
    res.status(500).json({ error: 'Failed to save price reference' });
  }
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown inventory API endpoint.' }));
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err.status === 413)
    return res.status(413).json({ error: 'Batch is too large. Try fewer items at a time.' });
  if (err.status === 400) return res.status(400).json({ error: 'Invalid request.' });
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

async function startServer() {
  try {
    // Vite middleware for development
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        configLoader: 'runner',
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.join(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }

    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Critical error during server startup:', error);
    process.exit(1);
  }
}

if (!process.env.VERCEL)
  startServer().catch((err) => {
    console.error('Failed to start server (outer):', err);
    process.exit(1);
  });

export default app;
