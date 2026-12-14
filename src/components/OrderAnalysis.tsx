import type { Order } from '../types';

const money = (cents: number) =>
  '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function rank(orders: Order[], key: (o: Order) => string, amount: (o: Order) => number) {
  const groups = new Map<string, number>();
  for (const o of orders) groups.set(key(o), (groups.get(key(o)) ?? 0) + amount(o));
  return [...groups].sort((a, b) => b[1] - a[1]).slice(0, 5);
}
function Ranking({
  title,
  rows,
  currency = false,
}: {
  title: string;
  rows: [string, number][];
  currency?: boolean;
}) {
  return (
    <section className="bg-white border border-slate-200 p-5 rounded space-y-4">
      <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      {!rows.length && <p className="text-sm text-slate-500">No priced purchases in this selection.</p>}
      {rows.map(([label, value]) => (
        <div key={label}>
          <div className="flex justify-between gap-3 text-sm mb-1">
            <span className="break-all">{label}</span>
            <strong className="tabular-nums">{currency ? money(value) : value.toLocaleString()}</strong>
          </div>
          <div className="h-2 bg-slate-100 rounded">
            <div
              className={'h-full rounded ' + (currency ? 'bg-teal-600' : 'bg-[#0055A4]')}
              style={{ width: (100 * value) / (rows[0][1] || 1) + '%' }}
            />
          </div>
        </div>
      ))}
    </section>
  );
}
export default function OrderAnalysis({ orderHistory: orders }: { orderHistory: Order[] }) {
  if (!orders.length) return null;
  const priced = orders.filter((o) => o.cost != null);
  const cents = (o: Order) => Math.round(Number(o.cost) * 100);
  const cards = ['Completed', 'Pending'].map((status) => {
    const group = orders.filter((o) => o.status === status);
    const known = group.filter((o) => o.cost != null);
    return [
      status === 'Completed' ? 'Completed spend' : 'Pending value',
      known.length ? money(known.reduce((n, o) => n + cents(o), 0)) : '—',
      group.length + ' records · ' + known.length + ' priced',
    ];
  });
  cards.push(
    [
      'Total pieces',
      orders.reduce((n, o) => n + o.quantity, 0).toLocaleString(),
      orders.length + ' purchase records',
    ],
    [
      'Price coverage',
      Math.round((priced.length / orders.length) * 100) + '%',
      orders.length - priced.length + ' missing prices',
    ],
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map(([title, value, note]) => (
          <div key={title} className="p-4 bg-white border border-slate-200 rounded">
            <h3 className="text-sm font-semibold text-slate-600">{title}</h3>
            <p className="font-bold text-xl sm:text-2xl text-[#0055A4] my-2 tabular-nums break-all">
              {value}
            </p>
            <p className="text-xs text-slate-500">{note}</p>
          </div>
        ))}
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        <Ranking
          title="Top items by pieces"
          rows={rank(
            orders,
            (o) => o.itemName + ' · ' + o.itemId,
            (o) => o.quantity,
          )}
        />
        <Ranking
          title="Top suppliers by recorded value"
          rows={rank(priced, (o) => o.supplierName || 'Unspecified', cents)}
          currency
        />
      </div>
    </div>
  );
}
