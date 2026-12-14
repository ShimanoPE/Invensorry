import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { BarChart3, PieChart as PieChartIcon } from 'lucide-react';
import type { Order } from '../types';

export default function OrderAnalysis({ orderHistory }: { orderHistory: Order[] }) {
  // Calculate Order Analysis Data
  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const recentOrders = orderHistory.filter((o) => {
    const d = new Date(o.date);
    return !isNaN(d.getTime()) ? d >= oneYearAgo : true; // Fallback if date parsing fails
  });

  const frequencyData: { name: string; value: number }[] = [];
  const costData: { name: string; value: number }[] = [];

  const grouped = recentOrders.reduce((acc: Record<string, { count: number; cost: number }>, order) => {
    if (!acc[order.itemName]) acc[order.itemName] = { count: 0, cost: 0 };
    acc[order.itemName].count += 1;
    acc[order.itemName].cost += Number(order.cost) || 0;
    return acc;
  }, Object.create(null));

  Object.entries(grouped as Record<string, { count: number; cost: number }>).forEach(([name, data]) => {
    frequencyData.push({ name, value: data.count });
    if (data.cost > 0) {
      costData.push({ name, value: data.cost });
    }
  });

  const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884d8', '#f26a8d', '#0055A4', '#e11d48'];

  return recentOrders.length ? (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="bg-white rounded-sm shadow-sm border border-slate-200 p-6">
        <h3 className="text-sm font-black uppercase tracking-widest text-slate-900 flex items-center gap-2 mb-6">
          <BarChart3 className="w-4 h-4 text-[#0055A4]" />
          Order Frequency (Last 1 Year)
        </h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={frequencyData}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={80}
                paddingAngle={5}
                isAnimationActive={false}
                dataKey="value"
                label={({ percent, value }) => `${value} (${(percent * 100).toFixed(0)}%)`}
              >
                {frequencyData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                formatter={(value: number) => [`${value} orders`, 'Frequency']}
                contentStyle={{
                  borderRadius: '4px',
                  border: '1px solid #e2e8f0',
                  fontSize: '12px',
                  fontFamily: 'monospace',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white rounded-sm shadow-sm border border-slate-200 p-6">
        <h3 className="text-sm font-black uppercase tracking-widest text-slate-900 flex items-center gap-2 mb-6">
          <PieChartIcon className="w-4 h-4 text-emerald-500" />
          Cost Analysis (Last 1 Year)
        </h3>
        <div className="h-64">
          {costData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={costData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={5}
                  isAnimationActive={false}
                  dataKey="value"
                  label={({ percent, value }) => `$${value.toFixed(2)} (${(percent * 100).toFixed(0)}%)`}
                >
                  {costData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: number) => [`$${value.toFixed(2)}`, 'Cost']}
                  contentStyle={{
                    borderRadius: '4px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                    fontFamily: 'monospace',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-slate-400 text-sm font-mono">
              No cost data available.
            </div>
          )}
        </div>
      </div>
    </div>
  ) : null;
}
