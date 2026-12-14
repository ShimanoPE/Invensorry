import { useState } from 'react';
import type { InventoryItem, Order, PriceReference } from '../types';
import { api } from '../services/api';
import { toast } from 'sonner';

export function unitPrice(cost: number, quantity: number) {
  return Number((Number(cost) / quantity).toFixed(6)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
}

export function Pieces({
  value,
  onChange,
  initial = 1,
}: {
  value?: string;
  onChange?: (value: string) => void;
  initial?: number;
}) {
  const [local, setLocal] = useState(String(initial));
  const update = onChange || setLocal;
  return (
    <div className="flex items-center gap-1 text-xs font-semibold">
      <label className="flex items-center gap-1">
        <input
          type="number"
          name="quantity"
          aria-label="Pieces"
          className="rounded border border-slate-300 bg-white w-20 p-2"
          min="1"
          max="2147483647"
          required
          value={value ?? local}
          onChange={(e) => update(e.target.value)}
        />
        pcs
      </label>
      {['1', '10'].map((n) => (
        <button
          key={n}
          type="button"
          className="rounded px-2 py-2 bg-blue-50 text-blue-800 hover:bg-blue-100"
          onClick={() => update(n)}
        >
          {n} pcs
        </button>
      ))}
    </div>
  );
}

export function Restock({
  items,
  orders,
  prices,
  close,
  refresh,
  done,
}: {
  items: InventoryItem[];
  orders: Order[];
  prices: PriceReference[];
  close: () => void;
  refresh: () => void;
  done: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState(() =>
    items.map((item) => {
      const order = orders.find((o) => o.itemId === item.id && o.status === 'Pending');
      return {
        item,
        order,
        quantity: String(order?.quantity ?? 1),
        cost: String(order?.cost ?? ''),
        supplierName: order?.supplierName || '',
      };
    }),
  );
  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      await api.restockBatch(
        rows.map(({ item, order, cost, quantity, supplierName }) => ({
          id: item.id,
          expectedStatus: item.status,
          orderId: order?.id,
          quantity: Number(quantity),
          supplierName,
          cost: cost === '' ? undefined : Number(cost),
        })),
      );
      toast.success('Restocked ' + (items.length === 1 ? items[0].name : items.length + ' items'));
      done();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Restock failed');
    } finally {
      refresh();
      setBusy(false);
    }
  }
  const field = 'w-full rounded border border-slate-300 bg-white p-2 text-sm font-normal';
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3">
      <form
        role="dialog"
        aria-label="Restock items"
        className="bg-white rounded shadow-xl w-full max-w-xl max-h-full overflow-auto text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <header className="p-5 border-b">
          <h2 className="font-bold text-lg text-blue-900">Restock · {rows.length} selected</h2>
          <p className="text-slate-600">
            Enter the total for all pieces. Leave price blank to keep any recorded cost. Add a supplier to
            save a new price reference.
          </p>
        </header>
        {rows.map((row, i) => {
          const refs = prices.filter((p) => p.itemId === row.item.id);
          const patch = (values: Partial<typeof row>) =>
            setRows((old) => old.map((r, j) => (i === j ? { ...r, ...values } : r)));
          return (
            <fieldset key={row.item.id} disabled={busy} className="p-5 border-b space-y-3 font-semibold">
              <h3 className="break-words">
                {row.item.name} · {row.item.id} <span className="text-slate-500">{row.item.status}</span>
              </h3>
              {refs.length > 0 && (
                <select
                  className={field}
                  aria-label="Use saved price"
                  value=""
                  onChange={(e) => {
                    const p = refs[Number(e.target.value)];
                    patch({
                      supplierName: p.supplierName,
                      cost: String(p.price),
                      quantity: String(p.quantity),
                    });
                  }}
                >
                  <option value="" disabled>
                    Use saved price…
                  </option>
                  {refs.map((p, j) => (
                    <option key={j} value={j}>
                      {p.supplierName} · ${p.price} / {p.quantity} pcs
                    </option>
                  ))}
                </select>
              )}
              <div className="grid sm:grid-cols-2 gap-3">
                <label>
                  Supplier
                  <input
                    className={field}
                    maxLength={255}
                    required={!!row.order}
                    value={row.supplierName}
                    onChange={(e) => patch({ supplierName: e.target.value })}
                  />
                </label>
                <label>
                  Total price ($)
                  <input
                    className={field}
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Optional"
                    value={row.cost}
                    onChange={(e) => patch({ cost: e.target.value })}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2 justify-between items-center">
                <Pieces value={row.quantity} onChange={(quantity) => patch({ quantity })} />
                {Number(row.quantity) > 0 && (row.cost !== '' || row.order?.cost != null) && (
                  <span className="text-blue-800">
                    ${unitPrice(Number(row.cost || row.order?.cost), Number(row.quantity))} / pc
                  </span>
                )}
              </div>
            </fieldset>
          );
        })}
        <footer className="sticky bottom-0 bg-white p-4 flex justify-between border-t">
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="rounded bg-[#0055A4] text-white px-4 py-3 font-bold" disabled={busy}>
            {busy ? 'Saving…' : 'Confirm restock'}
          </button>
        </footer>
      </form>
    </div>
  );
}
