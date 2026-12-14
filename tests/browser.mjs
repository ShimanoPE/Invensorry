import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { base, close, flow } from './fixture.mjs';
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
let errors = [];
p.on('pageerror', (err) => {
  errors.push(err.message);
  console.log('pageerror', err.message);
});

p.setDefaultTimeout(8000);

const btn = (name) => p.getByRole('button', { name, exact: true });
const click = (name) => btn(name).first().click();
const txt = (t) => p.getByText(t, { exact: true }).filter({ visible: true }).first();
const wait = (t) => txt(t).waitFor();
const login = async (pin) => {
  await click('Admin');
  await wait('Admin Access');
  await p.keyboard.type(pin);
  await btn('Settings').waitFor();
};
const width = async (name) =>
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + ' overflows viewport',
  );
try {
  await p.route(
    '**/api/inventory',
    (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Temporary problem"}' }),
    { times: 1 },
  );
  await p.goto(base);
  await click('Retry');
  await click('Developer');
  await p.getByLabel('Developer PIN').fill('2222');
  await click('Unlock');
  await p.getByLabel('Admin name').fill('Kim');
  await p.locator('input[name=adminPin]').fill('3141');
  await p
    .locator('input[name=flowUrl]')
    .fill('https://test.api.powerplatform.com/test/triggers/manual/invoke?sig=' + 'x'.repeat(320));
  await click('Save settings');
  await login('3141');
  await btn('Kim').waitFor();
  await click('Settings');
  await p.getByPlaceholder('Supplier Name', { exact: true }).fill('Acme');
  await p.getByPlaceholder('Email Address').fill('sales@example.com');
  await click('Add');
  await wait('sales@example.com');
  await p.locator('textarea').fill('Valve\nValve\nPipe');
  await click('Add Items');
  await btn('Restock').first().waitFor();
  assert.equal(await btn('Restock').count(), 2);
  assert(await btn('Restock').first().isDisabled());
  await width('mobile inventory');
  await p.getByRole('checkbox').first().check();
  await click('Request Quote');
  await wait('Select Supplier');
  await p.locator('select:visible').selectOption({ label: 'Acme' });
  await p.getByLabel('Close quote').click();
  await click('User');
  assert.equal(await p.getByRole('checkbox').count(), 0);
  assert.equal(await p.getByText(/Request Quote/).count(), 0);
  await click('Admin');

  await wait('Admin Access');
  await p.keyboard.type('3141');
  await btn('Settings').waitFor();
  await click('Order');
  await p.getByLabel('Supplier name').fill('Acme');
  await p.getByLabel('Cost of purchase').fill('12.50');
  await click('Confirm Order');
  await wait('Ordering');
  await click('Restock');
  await wait('Restocked Valve');
  await click('Order');
  assert.equal(await p.getByLabel('Supplier name').inputValue(), 'Acme');
  assert.equal(await p.getByLabel('Cost of purchase').inputValue(), '');
  await p.locator('select:visible').selectOption('0');
  assert.equal(await p.getByLabel('Cost of purchase').inputValue(), '12.5');
  await p.locator('select:visible').selectOption('');
  assert.equal(await p.getByLabel('Cost of purchase').inputValue(), '');
  await click('Confirm Order');
  await wait('Ordering');
  await click('Orders');
  await wait('Pending');
  await wait('Completed');
  await width('mobile orders');
  await p.locator('.recharts-pie-sector').first().waitFor();
  await click('Delete Record');
  await click('Delete');
  await txt('Pending').waitFor({ state: 'hidden' });
  await click('Inventory');
  await btn('Restock').first().waitFor();
  assert(await btn('Restock').first().isDisabled());
  await click('User');
  await click('QR Code');
  const dl = p.waitForEvent('download');
  await click('Export QR Image');
  assert.equal((await dl).suggestedFilename(), 'QR_MEC-001.png');
  await p.goto(base + 'api/quick-report/MEC-001');
  await wait('Report Low Stock?');
  await click('Confirm');
  await wait('Reported!');
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.reload();
  await wait('Low Stock');
  await login('3141');
  await click('Prices');
  await wait('$12.50');
  await click('Orders');
  await wait('Acme');
  await click('Inventory');
  await click('Restock');
  await wait('Restocked Valve');
  await click('Developer');
  await p.getByLabel('Developer PIN').fill('2222');
  await click('Unlock');
  await click('Test saved flow');
  await wait('Test accepted by Power Automate.');
  assert.deepEqual(
    flow.filter((e) => e.event !== 'weekly').map((e) => e.event),
    ['low-stock', 'test'],
  );
  await click('Close');
  await click('Orders');
  const csv = p.waitForEvent('download');
  await click('Generate Order Report');
  assert.match((await csv).suggestedFilename(), /^order_report_/);
  assert.deepEqual(errors, []);
  console.log('BROWSER PASS');
} catch (e) {
  console.log((await p.locator('body').innerText()).slice(-900));
  throw e;
} finally {
  await browser.close();
  await close();
}
