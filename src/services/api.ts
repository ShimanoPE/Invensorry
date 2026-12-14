import type { InventoryItem, Order, PriceReference, Supplier } from '../types';

let token = '';
let ready: Promise<{ realtime: boolean }> | undefined;
let onExpired: (() => void) | undefined;

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const session = token;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000),
    ...init,
    headers: { ...init.headers, ...(session ? { Authorization: session } : {}) },
  });
  if (response.status === 401 && session && session === token && url !== '/api/login') {
    token = '';
    onExpired?.();
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(
      'Inventory API unavailable (HTTP ' + response.status + '). Check the deployment and retry.',
    );
  }
  const data = await response.json();
  // A rejected notification can still include the current stock snapshot for local export.
  if (!response.ok && !(url === '/api/send-report' && response.status === 502 && Array.isArray(data.items)))
    throw new Error(data.error || 'Inventory API request failed.');
  return data;
}

function post<T>(url: string, data: unknown) {
  return request<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export const api = {
  initDb() {
    return (ready ??= post<{ realtime: boolean }>('/api/init-db', {}).catch((error) => {
      ready = undefined;
      throw error;
    }));
  },
  login(pin: string) {
    return post<{ token: string; adminName: string }>('/api/login', { pin });
  },
  authorize(value: string) {
    token = value;
  },
  onExpired(handler?: () => void) {
    onExpired = handler;
  },
  logout() {
    if (token) post('/api/logout', {}).catch(() => {});
    token = '';
  },
  developer(data: unknown) {
    return post<{
      adminName: string;
      adminEmail: string;
      configured: boolean;
      reset: boolean;
      admins: { id: string; name: string }[];
    }>('/api/developer', data);
  },
  report(event: 'manual' | 'weekly') {
    return post<{ sent: boolean; items?: InventoryItem[]; error?: string }>('/api/send-report', { event });
  },
  getInventory() {
    return request<InventoryItem[]>('/api/inventory');
  },
  getOrders() {
    return request<Order[]>('/api/orders');
  },
  reportLowStock(id: string) {
    return post<{ notified: boolean }>('/api/inventory', { id, status: 'Low Stock' });
  },
  restock(item: InventoryItem, orderId?: string) {
    return post('/api/inventory', { id: item.id, status: 'Normal', expectedStatus: item.status, orderId });
  },
  restockBatch(
    items: {
      id: string;
      expectedStatus: string;
      orderId?: string;
      quantity: number;
      supplierName: string;
      cost?: number;
    }[],
  ) {
    return post('/api/inventory/bulk-restock', { items });
  },
  addOrder(
    order: Pick<Order, 'itemId' | 'cost'> & {
      supplierName: string;
      quantity?: number;
      expectedStatus?: InventoryItem['status'];
    },
  ) {
    return post<Order>('/api/orders', order);
  },
  deleteInventoryItems(ids: string[]) {
    return post('/api/inventory/bulk-delete', { ids });
  },
  deleteOrders(ids: string[]) {
    return post('/api/orders/bulk-delete', { ids });
  },
  bulkAddInventory(items: Pick<InventoryItem, 'name' | 'category'>[]) {
    return post<{ items: InventoryItem[]; skipped: number }>('/api/inventory/bulk-add', { items });
  },
  getPriceReferences(itemId: string) {
    return request<PriceReference[]>('/api/price-reference/' + encodeURIComponent(itemId));
  },
  getAllPriceReferences() {
    return request<PriceReference[]>('/api/price-reference');
  },
  savePriceReference(itemId: string, supplierName: string, price: number, quantity = 1) {
    return post('/api/price-reference', { itemId, supplierName, price, quantity });
  },
  getSuppliers() {
    return request<Supplier[]>('/api/suppliers');
  },
  saveSupplier(supplier: Pick<Supplier, 'name' | 'email'>) {
    return post('/api/suppliers', supplier);
  },
  deleteSupplier(id: string) {
    return request('/api/suppliers/' + encodeURIComponent(id), { method: 'DELETE' });
  },
};
