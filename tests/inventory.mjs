import assert from 'node:assert/strict';
import { api } from '../src/services/api.ts';
import { formatCsv, reportId } from '../src/services/reports.ts';
import { mock } from 'node:test';
import { base, client, close, db, flow, result } from './fixture.mjs';
let token = '';
async function call(path, body, status = 200) {
  const resp = await client(base + 'api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: token },
    body: JSON.stringify(body),
  });
  const data = await resp.json();
  assert.equal(resp.status, status, path + ' ' + JSON.stringify(data));
  return data;
}
try {
  await db.exec(`
    CREATE TABLE inv_settings(key varchar(255) PRIMARY KEY,value varchar(255) NOT NULL);
    CREATE TABLE inv_items(id varchar(255) PRIMARY KEY,name varchar(255) NOT NULL,category varchar(255) NOT NULL,status varchar(50) NOT NULL);
    INSERT INTO inv_items VALUES ('ELE-999','Existing','Electrical','Normal');
    CREATE TABLE inv_orders(id varchar(255) PRIMARY KEY,"itemName" text NOT NULL,"itemId" text NOT NULL,date text NOT NULL,status text NOT NULL);
    INSERT INTO inv_orders VALUES ('old','Archived','PNE-1045','2023-01-01','Completed');
  `);
  await Promise.all([call('init-db', {}), call('init-db', {})]);
  for (const path of [
    'orders',
    'suppliers',
    'price-reference',
    'price-reference/ELE-999',
    'power-automate/data',
  ])
    await call(path, undefined, 401);
  token = 'Bearer mock-flow-token';
  assert.equal((await call('power-automate/data')).orders.length, 1);
  token = '';
  await call('orders', undefined, 401);
  await call('init-db', {});
  await call('developer', { pin: '0000' }, 403);
  token = (await call('login', { pin: '1111' })).token;
  const cfg = await call('developer', {
    action: 'save',
    pin: '2222',
    adminPin: '1234',
    adminName: 'Test',
    adminEmail: '',
    flowUrl: 'https://test.api.powerplatform.com/a/triggers/manual/invoke?sig=' + 'x'.repeat(300),
  });
  assert.equal(cfg.configured, true);
  assert(!cfg.flowUrl);
  const items = [{ id: 'MEC-001', name: 'A', category: 'Mechanical' }];
  await call('inventory/bulk-add', { items }, 401);
  await call('login', { pin: '1111' }, 401);
  token = (await call('login', { pin: '1234' })).token;
  api.authorize(token);
  const batch = await api.bulkAddInventory([
    ...items,
    { ...items[0], name: '  a ' },
    { ...items[0], name: 'existing' },
  ]);
  assert.equal(batch.skipped, 2);
  const id = batch.items[0].id;
  assert.equal(id, 'MEC-1046');
  await call(
    'inventory/bulk-add',
    {
      items: [
        { ...items[0], name: 'Rejected' },
        { ...items[0], category: 'Invalid' },
      ],
    },
    400,
  );
  assert.equal((await api.getInventory()).length, 2);
  // Re-run the migration as a cold instance would, without resetting IDs.
  const { default: second } = await import('../server.ts?coldstart');
  const cold = second.listen(0, '127.0.0.1');
  await new Promise((resolve) => cold.once('listening', resolve));
  try {
    const response = await client('http://127.0.0.1:' + cold.address().port + '/api/init-db', {
      method: 'POST',
    });
    assert.equal(response.status, 200);
  } finally {
    cold.close();
  }
  const added = await Promise.all(
    ['First', 'Second', 'second'].map((name) => api.bulkAddInventory([{ name, category: 'Mechanical' }])),
  );
  const ids = added.flatMap((r) => r.items.map((i) => i.id));
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2);
  await api.deleteInventoryItems(ids);
  const next = (await api.bulkAddInventory([{ name: 'Third', category: 'Mechanical' }])).items[0];
  assert(!ids.includes(next.id));
  await api.deleteInventoryItems([next.id]);
  assert((await api.reportLowStock(id)).notified);
  await call('inventory', { id, status: 'Low Stock' }, 409);
  assert.equal(flow.length, 1);
  assert(!('name_key' in flow[0].items[0]));
  assert.equal(flow[0].adminName, 'Test');
  await call('send-report', { event: 'manual' });
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-14T00:00:00Z') });
  await call('send-report', { event: 'weekly' });
  await call('send-report', { event: 'weekly' });
  mock.timers.reset();
  await call('developer', { action: 'test', pin: '2222' });
  assert.deepEqual(
    flow.map((f) => f.event),
    ['low-stock', 'manual', 'weekly', 'test'],
  );
  result.ok = false;
  const failed = await call('developer', { action: 'test', pin: '2222' }, 502);
  assert.match(failed.error, /HTTP 502/);
  const failedReport = await api.report('manual');
  assert(failedReport.error);
  assert.equal(failedReport.items[0].id, id);
  const current = async () => (await api.getInventory()).find((i) => i.id === id);
  const placed = await api.addOrder({ itemId: id, supplierName: 'A' });
  await call('inventory/bulk-delete', { ids: ['ELE-999', id] }, 409);
  assert.equal((await api.getInventory()).length, 2);
  await call('inventory', { id, status: 'Normal', expectedStatus: 'Low Stock' }, 409);
  await call('orders/bulk-delete', { ids: ['unknown', placed.id] }, 409);
  assert.equal((await current()).status, 'Ordering');
  await api.deleteOrders([placed.id]);
  assert.equal((await current()).status, 'Low Stock');
  for (const price of [-1, 1.235, 'NaN']) {
    await call('price-reference', { itemId: id, supplierName: 'A', price }, 400);
    await call('orders', { itemId: id, cost: price, supplierName: 'A' }, 400);
  }
  await call('price-reference', { itemId: 'missing', supplierName: 'A', price: 10 }, 409);
  const purchases = [];
  for (const [cost, supplierName] of [
    [12, 'A'],
    [undefined, 'A'],
    [0, 'B'],
  ]) {
    const order = { itemId: id, cost, supplierName };
    purchases.push(await api.addOrder(order));
    await call('orders', order, 409);
    await call('inventory', { id, status: 'Normal', expectedStatus: 'Ordering', orderId: 'old-order' }, 409);
    await api.restock(await current(), purchases.at(-1).id);
    assert.equal((await current()).status, 'Normal');
  }
  const orders = await api.getOrders();
  assert.equal(orders.length, 4);
  assert(orders.every((o) => o.status === 'Completed'));
  assert.equal(orders.find((o) => o.id === purchases[1].id).cost, null);
  assert.deepEqual(
    (await api.getPriceReferences(id)).map((p) => Number(p.price)),
    [0, 12],
  );
  const pending = await api.addOrder({ itemId: id, supplierName: 'A', cost: 17.25 });
  await api.deleteOrders([pending.id]);
  assert.equal((await current()).status, 'Normal');
  assert.equal(Number((await api.getPriceReferences(id))[0].price), 17.25);
  assert.equal((await api.reportLowStock(id)).notified, false);
  assert.equal((await current()).status, 'Low Stock');
  assert.equal(reportId('https://example.org/api/quick-report/MEC-001'), 'MEC-001');
  assert.equal(reportId('https://example.org/?scan=PNE-001'), 'PNE-001');
  assert.equal(reportId('https://example.org/?reportLowStock=ELE-001'), 'ELE-001');
  assert.equal(formatCsv([['Valve "A", B', 0, null], ['=2+2']]), `"Valve ""A"", B","0",""\r\n"'=2+2"`);
  {
    const developer = { action: 'save', pin: '2222', adminName: 'Test', adminEmail: '' };
    await call('developer', { ...developer, admins: [{ name: 'Second', pin: '1234' }] }, 400);
    const added = await call('developer', { ...developer, admins: [{ name: 'Second', pin: '9876' }] });
    assert.deepEqual(Object.keys(added.admins[0]).sort(), ['id', 'name']);
    await call('orders', undefined, 401);
    const second = await call('login', { pin: '9876' });
    assert.equal(second.adminName, 'Second');
    token = second.token;
    const other = (await call('inventory')).find((i) => i.status === 'Normal');
    const purchase = await call('orders', {
      itemId: other.id,
      supplierName: 'Vendor',
      quantity: 10,
      cost: 50,
    });
    assert.equal(purchase.orderedBy, 'Second');
    const first = { id, expectedStatus: 'Low Stock', quantity: 17 };
    const next = { id: other.id, expectedStatus: 'Ordering', orderId: purchase.id, quantity: 10, cost: 25 };
    const receive = (items, status) => call('inventory/bulk-restock', { items }, status);
    await receive([first, { ...next, quantity: 0 }], 400);
    await receive([first, { ...next, orderId: 'stale' }], 409);
    assert.equal((await current()).status, 'Low Stock');
    await receive([first, next], 200);
    const history = await call('orders');
    assert.equal(history.find((o) => o.id === purchase.id).restockedBy, 'Second');
    assert.equal(history.find((o) => o.quantity === 17).cost, null);
    const ref = (await call('price-reference/' + other.id))[0];
    assert.equal(ref.quantity, 10);
    assert.equal(Number(ref.price), 25);
    await call('developer', { ...developer, admins: [] });
    await call('orders', undefined, 401);
    await call('login', { pin: '9876' }, 401);
    token = (await call('login', { pin: '1234' })).token;
    api.authorize(token);
  }
  await call('logout', {});
  let expired = false;
  api.onExpired(() => {
    expired = true;
  });
  await assert.rejects(api.getOrders(), /Sign in/);
  assert(expired);
  console.log('PASS');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await close();
}
