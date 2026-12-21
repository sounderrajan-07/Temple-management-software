import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, FormField, KpiCard, Modal, StatusBadge } from '../../components/ui';

export default function InventoryPage() {
  const toast = useToast();
  const [data, setData] = useState({ items: [], movements: [], lowStockCount: 0 });
  const [form, setForm] = useState({
    name: '',
    category: 'Pooja Samagri',
    unit: 'kg',
    quantity: 20,
    min_threshold: 10,
    vendor_name: '',
    item_type: 'consumable',
    next_maintenance_date: '',
  });
  const [moveItem, setMoveItem] = useState(null);
  const [moveForm, setMoveForm] = useState({ movement_type: 'out', quantity: 1, reason: '' });

  function load() {
    api.get('/ops/inventory').then(setData).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    try {
      await api.post('/ops/inventory', form);
      toast.push('Inventory item added', { tone: 'success' });
      setForm({ ...form, name: '', vendor_name: '' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to add item', { tone: 'error' });
    }
  }

  async function handleMove(e) {
    e.preventDefault();
    if (!moveItem) return;
    try {
      const res = await api.post(`/ops/inventory/${moveItem.id}/move`, moveForm);
      setMoveItem(null);
      toast.push(
        res.isLowStock ? `Low-stock alert triggered for ${res.item.name}!` : 'Stock updated',
        { tone: res.isLowStock ? 'warning' : 'success' }
      );
      load();
    } catch (err) {
      toast.push(err.message || 'Stock movement failed', { tone: 'error' });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Inventory &amp; Temple Assets</h1>
        <p className="text-body-md text-on-surface-variant">
          Pooja samagri, Annadhanam provisions, low-stock alerts, stock movements, and asset maintenance
        </p>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Total Items & Assets" value={data.items.length} icon="inventory_2" />
        <KpiCard
          label="Low Stock Alerts"
          value={data.lowStockCount}
          accent={data.lowStockCount > 0 ? 'warning' : 'success'}
          icon="warning"
        />
        <KpiCard label="Stock Movements" value={data.movements.length} icon="swap_horiz" />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 flex flex-col gap-6">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-outline-variant font-title text-title-lg">Stock &amp; Asset Register</div>
            <DataTable
              rows={data.items}
              emptyMessage="No inventory items added yet."
              columns={[
                { key: 'name', label: 'Item', render: (i) => <div><div className="font-medium">{i.name}</div><div className="text-label-sm text-on-surface-variant">{i.category} • {i.vendor_name || '—'}</div></div> },
                { key: 'item_type', label: 'Type', className: 'capitalize' },
                { key: 'quantity', label: 'Stock', align: 'right', className: 'font-mono font-bold', render: (i) => `${i.quantity} ${i.unit}` },
                {
                  key: 'status',
                  label: 'Alert',
                  render: (i) => {
                    const low = i.item_type === 'consumable' && Number(i.quantity) <= Number(i.min_threshold);
                    return <StatusBadge status={low ? 'cancelled' : 'confirmed'} label={low ? 'Low Stock' : 'OK'} />;
                  },
                },
              ]}
              renderRowActions={(i) => (
                <Button size="sm" variant="outline" onClick={() => { setMoveItem(i); setMoveForm({ movement_type: 'out', quantity: 1, reason: '' }); }}>
                  Stock In/Out
                </Button>
              )}
            />
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-outline-variant font-title text-title-lg">Recent Stock Movements</div>
            <DataTable
              rows={data.movements}
              columns={[
                { key: 'item_name', label: 'Item' },
                { key: 'movement_type', label: 'Type', className: 'uppercase font-mono text-label-sm' },
                { key: 'quantity', label: 'Qty', align: 'right', className: 'font-mono', render: (m) => `${m.quantity} ${m.unit}` },
                { key: 'reason', label: 'Reason' },
              ]}
              pageSize={6}
            />
          </div>
        </section>

        <section className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-4">Add Inventory / Asset</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <FormField label="Item / Asset Name" required>
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="min-h-[40px] px-3 py-2 rounded border border-outline" required />
            </FormField>
            <div className="grid grid-cols-2 gap-2">
              <FormField label="Type">
                <select value={form.item_type} onChange={(e) => setForm({ ...form, item_type: e.target.value })} className="min-h-[40px] px-2.5 py-1.5 rounded border border-outline">
                  <option value="consumable">Consumable</option>
                  <option value="asset">Temple Asset</option>
                </select>
              </FormField>
              <FormField label="Unit">
                <input type="text" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="min-h-[40px] px-2.5 py-1.5 rounded border border-outline" />
              </FormField>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <FormField label="Initial Qty">
                <input type="number" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} className="min-h-[40px] px-2.5 py-1.5 rounded border border-outline font-mono" />
              </FormField>
              <FormField label="Low Threshold">
                <input type="number" value={form.min_threshold} onChange={(e) => setForm({ ...form, min_threshold: Number(e.target.value) })} className="min-h-[40px] px-2.5 py-1.5 rounded border border-outline font-mono" />
              </FormField>
            </div>
            <FormField label="Vendor Name">
              <input type="text" value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} className="min-h-[40px] px-3 py-2 rounded border border-outline" />
            </FormField>
            <Button type="submit" variant="primary" size="md">Add Item</Button>
          </form>
        </section>
      </div>

      <Modal open={Boolean(moveItem)} onClose={() => setMoveItem(null)} title={moveItem ? `Stock Adjustment: ${moveItem.name}` : ''}>
        <form onSubmit={handleMove} className="flex flex-col gap-3">
          <FormField label="Movement Type">
            <select value={moveForm.movement_type} onChange={(e) => setMoveForm({ ...moveForm, movement_type: e.target.value })} className="min-h-[40px] px-3 py-2 rounded border border-outline">
              <option value="in">Stock In (+)</option>
              <option value="out">Stock Out (-)</option>
              <option value="adjust">Set Exact Quantity</option>
            </select>
          </FormField>
          <FormField label="Quantity" required>
            <input type="number" min="0" value={moveForm.quantity} onChange={(e) => setMoveForm({ ...moveForm, quantity: Number(e.target.value) })} className="min-h-[40px] px-3 py-2 rounded border border-outline font-mono" required />
          </FormField>
          <FormField label="Reason" required>
            <input type="text" placeholder="Daily Annadhanam / Purchase" value={moveForm.reason} onChange={(e) => setMoveForm({ ...moveForm, reason: e.target.value })} className="min-h-[40px] px-3 py-2 rounded border border-outline" required />
          </FormField>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setMoveItem(null)}>Cancel</Button>
            <Button type="submit" variant="primary">Apply Movement</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
