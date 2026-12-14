import { Restock, Pieces, unitPrice } from './components/Restock';
import React, { lazy, Suspense, useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import {
  PackagePlus,
  CheckCircle,
  CheckCircle2,
  AlertTriangle,
  List,
  AlertCircle,
  Settings,
  Plus,
  ShoppingCart,
  Trash2,
  X,
  FileText,
  Shield,
  User,
  Cog,
  Wind,
  Zap,
  Lock,
  QrCode,
  HelpCircle,
  Printer,
  Search,
  DollarSign,
} from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { QRCodeCanvas } from 'qrcode.react';
import { Category, InventoryItem, Order, PriceReference, Supplier } from './types';
import { api } from './services/api';
import { AdminPinModal } from './components/AdminPinModal';
import { RFQModal } from './components/RFQModal';
import { SupplierManagement } from './components/SupplierManagement';
import { Developer } from './components/Developer';
import { downloadCsv, reportId } from './services/reports';

const QRScannerModal = lazy(() => import('./components/QRScannerModal'));
const OrderAnalysis = lazy(() => import('./components/OrderAnalysis'));

const emptyOrder = {
  isOpen: false,
  item: null,
  supplierName: '',
  cost: '',
  quantity: '1',
  priceReferences: [],
};

export default function App() {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [activeTab, setActiveTab] = useState<'inventory' | 'settings' | 'orders' | 'prices'>('inventory');
  const [bulkItemsText, setBulkItemsText] = useState('');
  const [userRole, setUserRole] = useState<'Admin' | 'User'>('User');
  const [selectedCategory, setSelectedCategory] = useState<Category>('Mechanical');
  const [stockStatus, setStockStatus] = useState('All');
  const [orderStatus, setOrderStatus] = useState('All');
  const [days, setDays] = useState(0);
  const [receiving, setReceiving] = useState<InventoryItem[]>([]);
  const [filterCategory, setFilterCategory] = useState<Category | 'All'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderHistory, setOrderHistory] = useState<Order[]>([]);
  const [adminName, setAdminName] = useState('Admin');
  const [developer, setDeveloper] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const [qrModal, setQrModal] = useState<{ isOpen: boolean; item: InventoryItem | null }>({
    isOpen: false,
    item: null,
  });
  const [allPriceReferences, setAllPriceReferences] = useState<PriceReference[]>([]);
  const [checkedItems, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [isProcessing, setIsProcessing] = useState(false);
  const [isQRScannerOpen, setIsQRScannerOpen] = useState(false);
  const [rfqModal, setRfqModal] = useState<{ isOpen: boolean; selectedIds: string[] }>({
    isOpen: false,
    selectedIds: [],
  });
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const fetchNumber = useRef(0);
  const qrCanvas = useRef<HTMLCanvasElement>(null);

  // Admin Auth State
  const [showAdminPinModal, setShowAdminPinModal] = useState(false);

  // Delete Modal State
  const [deleteModal, setDeleteModal] = useState<{ isOpen: boolean; itemIds: string[] }>({
    isOpen: false,
    itemIds: [],
  });
  const [deleteOrderModal, setDeleteOrderModal] = useState<{ isOpen: boolean; orderIds: string[] }>({
    isOpen: false,
    orderIds: [],
  });
  const [checkedOrders, setSelectedOrderIds] = useState<Set<string>>(new Set());

  // Order Modal State
  const [orderModal, setOrderModal] = useState<{
    isOpen: boolean;
    item: InventoryItem | null;
    supplierName: string;
    cost: string;
    quantity: string;
    priceReferences: PriceReference[];
  }>(emptyOrder);

  // Tutorial Modal State
  const [tutorialModal, setTutorialModal] = useState<{ isOpen: boolean; view: 'Admin' | 'User' }>({
    isOpen: false,
    view: 'User',
  });

  // Bulk QR Modal State
  const [bulkQrModal, setBulkQrModal] = useState<{ isOpen: boolean; items: InventoryItem[] }>({
    isOpen: false,
    items: [],
  });

  // Scanned Report Modal State
  const [scannedReportItem, setScannedReportItem] = useState<InventoryItem | null>(null);
  const [showScannedReportModal, setShowScannedReportModal] = useState(false);
  const [scannedReportStatus, setScannedReportStatus] = useState<'confirm' | 'success' | 'cancelled'>(
    'confirm',
  );

  const signOut = useCallback(() => {
    api.logout();
    setReceiving([]);
    setDays(0);
    setOrderStatus('All');
    fetchNumber.current++;
    setUserRole('User');
    setActiveTab('inventory');
    setAdminName('Admin');
    setSelectedItemIds(new Set());
    setSelectedOrderIds(new Set());
    setBulkItemsText('');
    setOrderHistory([]);
    setAllPriceReferences([]);
    setSuppliers([]);
    setOrderModal(emptyOrder);
    setDeleteModal({ isOpen: false, itemIds: [] });
    setDeleteOrderModal({ isOpen: false, orderIds: [] });
    setRfqModal({ isOpen: false, selectedIds: [] });
    setBulkQrModal({ isOpen: false, items: [] });
  }, []);

  const fetchData = useCallback(async () => {
    const current = ++fetchNumber.current;
    try {
      await api.initDb();
      const admin = userRole === 'Admin';
      const [items, orders, prices, vendors] = await Promise.all([
        api.getInventory(),
        admin ? api.getOrders() : [],
        admin ? api.getAllPriceReferences() : [],
        admin ? api.getSuppliers() : [],
      ]);
      // Discard older refreshes that finish after a newer server event or a role change.
      if (current !== fetchNumber.current) return;
      setInventory(items);
      setOrderHistory(orders.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)));
      setAllPriceReferences(prices);
      setSuppliers(vendors);
      setSelectedItemIds((prev) => new Set(items.filter((i) => prev.has(i.id)).map((i) => i.id)));
      setSelectedOrderIds((prev) => new Set(orders.filter((o) => prev.has(o.id)).map((o) => o.id)));
      setLoaded(true);
      setLoadError('');
    } catch (error) {
      if (current === fetchNumber.current)
        setLoadError(error instanceof Error ? error.message : 'Database unavailable');
    } finally {
      if (current === fetchNumber.current) setIsLoading(false);
    }
  }, [userRole]);

  useEffect(() => {
    api.onExpired(signOut);
    return () => api.onExpired();
  }, [signOut]);

  useEffect(() => {
    let active = true;
    let socket: ReturnType<typeof io> | undefined;
    function refresh() {
      if (!document.hidden) void fetchData();
    }
    void fetchData();
    api
      .initDb()
      .then(({ realtime }) => {
        if (!active || !realtime) return;
        socket = io({ reconnectionAttempts: 3 });
        socket.on('inventory-updated', refresh);
        socket.on('connect', refresh);
      })
      .catch(() => {
        /* fetchData shows a retry banner. */
      });
    const timer = setInterval(() => {
      if (!socket?.connected) refresh();
    }, 60000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      fetchNumber.current++;
      socket?.disconnect();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [fetchData]);

  useEffect(() => {
    setSelectedItemIds(new Set());
  }, [filterCategory, searchQuery, stockStatus]);
  useEffect(() => setSelectedOrderIds(new Set()), [days, orderStatus]);

  // Links and camera scans require the same confirmation, including old QR labels.
  useEffect(() => {
    const id = reportId(window.location.href);
    if (!loaded || !id) return;
    const item = inventory.find((i) => i.id === id);
    if (item) {
      setScannedReportItem(item);
      setScannedReportStatus('confirm');
      setShowScannedReportModal(true);
    } else toast.error('Item ' + id + ' not found.');
    window.history.replaceState({}, document.title, window.location.pathname);
  }, [inventory, loaded]);

  useEffect(() => {
    if (!loaded) return;
    let sent = false;
    function checkWeekly() {
      const local = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kuala_Lumpur',
        weekday: 'short',
        hour: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(new Date());
      if (
        !local.some((p) => p.type === 'weekday' && p.value === 'Mon') ||
        !local.some((p) => p.type === 'hour' && p.value === '08')
      ) {
        sent = false;
        return;
      }
      if (!sent && !document.hidden) {
        sent = true;
        api.report('weekly').catch((error) => {
          sent = false;
          toast.error(error.message);
        });
      }
    }
    checkWeekly();
    const timer = setInterval(checkWeekly, 60000);
    return () => clearInterval(timer);
  }, [loaded]);

  const confirmDeleteOrder = async () => {
    if (deleteOrderModal.orderIds.length === 0 || isProcessing) return;
    setIsProcessing(true);

    try {
      await api.deleteOrders(deleteOrderModal.orderIds);

      await fetchData();
      setSelectedOrderIds(new Set());
      setDeleteOrderModal({ isOpen: false, orderIds: [] });
      toast.success(
        deleteOrderModal.orderIds.length > 1
          ? 'Order records deleted successfully'
          : 'Order record deleted successfully',
      );
    } catch (error) {
      console.error('Error deleting order:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to delete order record(s)');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReportLowStock = async (item: InventoryItem) => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      const { notified } = await api.reportLowStock(item.id);
      await fetchData();
      toast.warning(`Low stock reported for ${item.name}.`, {
        style: {
          background: '#FFFBEB',
          borderColor: '#FDE68A',
          color: '#92400E',
        },
      });

      if (!notified) toast.warning('Stock saved. Power Automate notification unavailable.');
      return true;
    } catch (error) {
      void fetchData();
      toast.error(error instanceof Error ? error.message : 'Could not save report');
      return false;
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRestock = (item: InventoryItem) => setReceiving([item]);

  const handleRequestOrderClick = async (item: InventoryItem) => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      const priceReferences = await api.getPriceReferences(item.id);
      setOrderModal({
        isOpen: true,
        item,
        supplierName: priceReferences[0]?.supplierName || '',
        cost: '',
        quantity: '1',
        priceReferences,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load prices.');
    } finally {
      setIsProcessing(false);
    }
  };

  const confirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderModal.item || isProcessing) return;
    setIsProcessing(true);
    const item = orderModal.item;
    try {
      await api.addOrder({
        itemId: item.id,
        quantity: Number(orderModal.quantity),
        expectedStatus: item.status,
        supplierName: orderModal.supplierName.trim(),
        ...(orderModal.cost.trim() ? { cost: Number(orderModal.cost) } : {}),
      });
      setOrderModal(emptyOrder);
      await fetchData();
      toast.success(`Order recorded for ${item.name}. Awaiting delivery.`);
    } catch (error) {
      void fetchData();
      toast.error(error instanceof Error ? error.message : 'Failed to place order');
    } finally {
      setIsProcessing(false);
    }
  };

  const savePrice = async (e: React.FormEvent<HTMLFormElement>, item: InventoryItem) => {
    e.preventDefault();
    if (isProcessing) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    const supplier = String(fields.get('supplier') || '').trim();
    const price = parseFloat(String(fields.get('price')));
    if (!supplier || !Number.isFinite(price)) return toast.error('Enter a supplier and price.');
    setIsProcessing(true);
    try {
      await api.savePriceReference(item.id, supplier, price, Number(fields.get('quantity')));
      await fetchData();
      form.reset();
      toast.success('Price updated for ' + item.name);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save price reference');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeleteClick = (item: InventoryItem) => {
    setDeleteModal({ isOpen: true, itemIds: [item.id] });
  };

  const confirmDelete = async () => {
    if (deleteModal.itemIds.length === 0 || isProcessing) return;
    setIsProcessing(true);

    try {
      await api.deleteInventoryItems(deleteModal.itemIds);
      await fetchData();
      setSelectedItemIds(new Set());
      toast.success(
        deleteModal.itemIds.length > 1 ? 'Items deleted successfully.' : 'Item deleted successfully.',
      );
    } catch (error) {
      console.error('Failed to delete item(s):', error);
      toast.error(error instanceof Error ? error.message : 'Failed to delete item(s)');
    } finally {
      setDeleteModal({ isOpen: false, itemIds: [] });
      setIsProcessing(false);
    }
  };

  const handleBulkAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessing) return;
    const names = bulkItemsText
      .split('\n')
      .map((n) => n.trim())
      .filter((n) => n);
    if (names.length === 0) return toast.error('Enter at least one item name.');
    setIsProcessing(true);

    try {
      const { items, skipped } = await api.bulkAddInventory(
        names.map((name) => ({ name, category: selectedCategory })),
      );
      await fetchData();
      if (skipped) toast.warning(`Skipped ${skipped} duplicate item(s).`);
      if (!items.length) return;
      setSearchQuery('');
      setFilterCategory('All');
      setStockStatus('All');
      setBulkItemsText('');
      toast.success(`Added ${items.length} new item(s) to ${selectedCategory}`);
      setActiveTab('inventory');
    } catch (error) {
      console.error('Failed to add items:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to add items');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleQRScanSuccess = (decodedText: string) => {
    const itemId = reportId(decodedText);
    if (itemId) {
      const item = inventory.find((i) => i.id === itemId);
      if (item) {
        setFilterCategory('All');
        setStockStatus('All');
        setSearchQuery(itemId);
        if (activeTab === 'prices') return;
        setScannedReportItem(item);
        setScannedReportStatus('confirm');
        setShowScannedReportModal(true);
      } else {
        toast.error(`Item ${itemId} not found in inventory.`);
      }
    } else {
      toast.error(`Invalid QR code.`);
    }
  };

  const handleManualReport = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      const result = await api.report('manual');
      if (result.error) toast.error(result.error);
      if (!result.items?.length) {
        toast.info('No items are currently low on stock.');
        return;
      }
      if (result.sent) toast.success('Report accepted by Power Automate.');
      const date = new Date().toLocaleString();
      downloadCsv('low_stock_report', [
        ['Item ID', 'Description', 'Category', 'Status', 'Report Date'],
        ...result.items.map((i) => [i.id, i.name, i.category, i.status, date]),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Report unavailable.');
    } finally {
      setIsProcessing(false);
    }
  };

  const cutoff = Date.now() - days * 86400000;
  const visibleOrders = orderHistory.filter(
    (o) => (orderStatus === 'All' || orderStatus === o.status) && (!days || Date.parse(o.date) >= cutoff),
  );
  const handleGenerateOrderReport = () => {
    if (!visibleOrders.length) return toast.info('No matching orders.');
    downloadCsv('order_report', [
      [
        'Order ID',
        'Record date',
        'Item ID',
        'Item Name',
        'Supplier',
        'Pieces',
        'Total ($)',
        'Price per piece ($)',
        'Status',
        'Ordered by',
        'Restocked by',
        'Restocked at',
      ],
      ...visibleOrders.map((o) => [
        o.id,
        o.date,
        o.itemId,
        o.itemName,
        o.supplierName,
        o.quantity,
        o.cost == null ? '' : Number(o.cost).toFixed(2),
        o.cost == null ? '' : Number((Number(o.cost) / o.quantity).toFixed(6)),
        o.status,
        o.orderedBy,
        o.restockedBy,
        o.restockedAt,
      ]),
    ]);
  };

  const getCategoryIcon = (category: Category, className: string = 'w-4 h-4') => {
    switch (category) {
      case 'Mechanical':
        return <Cog className={className} />;
      case 'Pneumatic':
        return <Wind className={className} />;
      case 'Electrical':
        return <Zap className={className} />;
    }
  };

  const renderStatus = (item: InventoryItem) => {
    if (item.status === 'Ordering') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs font-bold uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/20">
          <AlertCircle className="w-3.5 h-3.5" />
          Ordering
        </span>
      );
    }
    if (item.status === 'Low Stock') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs font-bold uppercase tracking-wider bg-rose-500/10 text-rose-400 border border-rose-500/20">
          <AlertTriangle className="w-3.5 h-3.5" />
          Low Stock
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
        <CheckCircle className="w-3.5 h-3.5" />
        Normal
      </span>
    );
  };

  const selectedReference = orderModal.priceReferences.findIndex(
    (r) =>
      r.supplierName === orderModal.supplierName &&
      r.price.toString() === orderModal.cost &&
      String(r.quantity) === orderModal.quantity,
  );
  const filteredInventory = inventory.filter(
    (item) =>
      (activeTab === 'prices' || stockStatus === 'All' || item.status === stockStatus) &&
      (activeTab === 'prices' || filterCategory === 'All' || item.category === filterCategory) &&
      (item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.id.toLowerCase().includes(searchQuery.toLowerCase())),
  );

  // A live update may move a checked row out of the current filter.
  const selectedItemIds = new Set(filteredInventory.filter((i) => checkedItems.has(i.id)).map((i) => i.id));
  const selectedOrderIds = new Set(visibleOrders.filter((o) => checkedOrders.has(o.id)).map((o) => o.id));
  const eligible = filteredInventory.filter((i) => i.status !== 'Normal' && selectedItemIds.has(i.id));
  const control = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700';
  const exportPrices = () => {
    const rows = filteredInventory.flatMap((item) =>
      allPriceReferences
        .filter((p) => p.itemId === item.id)
        .map((p) => [
          item.id,
          item.name,
          item.category,
          p.supplierName,
          p.quantity,
          Number(p.price).toFixed(2),
          Number((Number(p.price) / p.quantity).toFixed(6)),
          p.updated,
        ]),
    );
    if (!rows.length) return toast.info('No matching price references.');
    downloadCsv('price_report', [
      ['Item ID', 'Item', 'Category', 'Supplier', 'Pieces', 'Total ($)', 'Price per piece ($)', 'Updated'],
      ...rows,
    ]);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0055A4]"></div>
      </div>
    );
  }

  return (
    <>
      <div className="min-h-screen bg-slate-50 font-sans text-slate-700 selection:bg-[#0055A4]/30 print:hidden">
        <Toaster
          position="bottom-center"
          theme="light"
          richColors
          closeButton
          duration={3000}
          visibleToasts={2}
        />

        {/* Header - Shimano Style */}
        <header className="bg-white border-b-2 border-[#0055A4] py-3 px-4 sm:px-6 shadow-sm flex items-center gap-3">
          <div className="bg-[#0055A4] p-1.5 rounded-sm shrink-0">
            <PackagePlus className="w-5 h-5 text-white" />
          </div>
          <div className="flex flex-col min-w-0">
            <h1 className="text-sm sm:text-2xl font-black sm:tracking-widest text-slate-900 uppercase italic leading-tight">
              Inventory Control
            </h1>
            <span className="hidden sm:inline sm:text-[8px] font-bold text-[#0055A4] uppercase tracking-[0.2em] mt-1 truncate">
              Production Engineering Ecosystem
            </span>
          </div>

          {/* Role Toggle & Tutorial */}
          <div className="ml-auto flex items-center gap-2 sm:gap-4">
            <button
              onClick={() => setTutorialModal({ isOpen: true, view: userRole })}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors text-slate-500 hover:text-[#0055A4] hover:bg-slate-100 border border-transparent hover:border-slate-200"
            >
              <HelpCircle className="w-4 h-4" /> Tutorial
            </button>
            <div className="flex items-center gap-1 bg-slate-50 p-1 rounded-md border border-slate-200">
              <button
                onClick={() => {
                  if (userRole !== 'Admin') {
                    setShowAdminPinModal(true);
                  }
                }}
                className={`flex items-center gap-1 px-2 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-sm transition-colors ${userRole === 'Admin' ? 'bg-[#0055A4] text-white' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Shield className="w-3 h-3" />
                <span className="max-w-24 truncate">{userRole === 'Admin' ? adminName : 'Admin'}</span>
              </button>
              <button
                disabled={isProcessing}
                onClick={signOut}
                className={`flex items-center gap-1 px-2 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-sm transition-colors ${userRole === 'User' ? 'bg-slate-700 text-white' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <User className="w-3 h-3" /> User
              </button>
            </div>
          </div>
        </header>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 justify-between items-center border-b border-slate-200 bg-white px-2 sm:px-6 lg:px-8">
          <div className="flex flex-wrap justify-around w-full sm:w-auto">
            <button
              className={`py-3 sm:py-4 px-1 sm:px-3 lg:px-5 text-[10px] sm:text-sm font-bold uppercase sm:tracking-widest flex flex-col sm:flex-row items-center gap-1 sm:gap-2 border-b-2 transition-colors ${activeTab === 'inventory' ? 'border-[#0055A4] text-[#0055A4]' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
              onClick={() => setActiveTab('inventory')}
            >
              <List className="w-4 h-4" /> Inventory
            </button>
            {userRole === 'Admin' && (
              <>
                <button
                  className={`py-3 sm:py-4 px-1 sm:px-3 lg:px-5 text-[10px] sm:text-sm font-bold uppercase sm:tracking-widest flex flex-col sm:flex-row items-center gap-1 sm:gap-2 border-b-2 transition-colors ${activeTab === 'orders' ? 'border-[#0055A4] text-[#0055A4]' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                  onClick={() => setActiveTab('orders')}
                >
                  <ShoppingCart className="w-4 h-4" /> Orders
                </button>
                <button
                  className={`py-3 sm:py-4 px-1 sm:px-3 lg:px-5 text-[10px] sm:text-sm font-bold uppercase sm:tracking-widest flex flex-col sm:flex-row items-center gap-1 sm:gap-2 border-b-2 transition-colors ${activeTab === 'prices' ? 'border-[#0055A4] text-[#0055A4]' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                  onClick={() => setActiveTab('prices')}
                >
                  <DollarSign className="w-4 h-4" /> Prices
                </button>
                <button
                  className={`py-3 sm:py-4 px-1 sm:px-3 lg:px-5 text-[10px] sm:text-sm font-bold uppercase sm:tracking-widest flex flex-col sm:flex-row items-center gap-1 sm:gap-2 border-b-2 transition-colors ${activeTab === 'settings' ? 'border-[#0055A4] text-[#0055A4]' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                  onClick={() => setActiveTab('settings')}
                >
                  <Settings className="w-4 h-4" /> Settings
                </button>
              </>
            )}
            <button
              className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2 py-3 px-1 sm:px-3 lg:px-4 text-[10px] sm:text-xs font-bold uppercase sm:tracking-widest text-slate-600"
              onClick={() => setDeveloper(true)}
            >
              <Lock className="w-4 h-4" />
              Developer
            </button>
          </div>
          {activeTab === 'inventory' && userRole === 'Admin' && (
            <button
              onClick={handleManualReport}
              disabled={isProcessing}
              className="inline-flex justify-center mb-2 w-full sm:w-auto lg:mb-0 items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0055A4] bg-[#0055A4]/10 hover:bg-[#0055A4]/20 rounded-sm transition-colors border border-[#0055A4]/30 disabled:opacity-50"
            >
              <FileText className="w-4 h-4" />
              {isProcessing ? 'Generating...' : 'Send low stock report'}
            </button>
          )}
          {activeTab === 'orders' && userRole === 'Admin' && (
            <button
              onClick={handleGenerateOrderReport}
              className="inline-flex justify-center mb-2 w-full sm:w-auto lg:mb-0 items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0055A4] bg-[#0055A4]/10 hover:bg-[#0055A4]/20 rounded-sm transition-colors border border-[#0055A4]/30"
            >
              <FileText className="w-4 h-4" />
              Generate Order Report
            </button>
          )}
        </div>

        {/* Main Content */}
        <main className="max-w-7xl mx-auto p-3 sm:p-6 lg:p-8">
          {loadError && (
            <div
              role="alert"
              className="mb-4 flex flex-wrap gap-3 items-center justify-between rounded border border-amber-300 bg-amber-50 p-4 text-sm"
            >
              <span>
                {loaded ? 'Data may be out of date. ' : 'Unable to load inventory. '}
                {loadError}
              </span>
              <button onClick={fetchData} className="font-bold text-[#0055A4]">
                Retry
              </button>
            </div>
          )}
          {activeTab === 'inventory' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3 items-center">
                <select
                  className={control}
                  aria-label="Stock status"
                  value={stockStatus}
                  onChange={(e) => setStockStatus(e.target.value)}
                >
                  {['All', 'Normal', 'Low Stock', 'Ordering'].map((status) => (
                    <option key={status} value={status}>
                      {status === 'All' ? 'All statuses' : status} (
                      {inventory.filter((i) => status === 'All' || i.status === status).length})
                    </option>
                  ))}
                </select>
                <span className="text-sm text-slate-600">{filteredInventory.length} matching</span>
                {userRole === 'Admin' && (
                  <button
                    className={control + ' sm:ml-auto'}
                    disabled={!filteredInventory.length}
                    onClick={() =>
                      downloadCsv('inventory_report', [
                        ['Item ID', 'Name', 'Category', 'Status'],
                        ...filteredInventory.map((i) => [i.id, i.name, i.category, i.status]),
                      ])
                    }
                  >
                    Export filtered inventory
                  </button>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setFilterCategory('All')}
                    className={`px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors border ${filterCategory === 'All' ? 'bg-[#0055A4] text-white border-[#0055A4]' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}`}
                  >
                    All Components
                  </button>
                  {(['Mechanical', 'Pneumatic', 'Electrical'] as Category[]).map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setFilterCategory(cat)}
                      className={`flex items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors border ${filterCategory === cat ? 'bg-[#0055A4] text-white border-[#0055A4]' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}`}
                    >
                      {getCategoryIcon(cat)}
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <div className="relative w-full sm:w-64">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <Search className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type="text"
                      placeholder="Search by name or ID..."
                      className="block w-full pl-10 pr-3 py-2 border border-slate-300 rounded-sm leading-5 bg-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#0055A4] focus:border-[#0055A4] sm:text-sm transition-colors"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <button
                    onClick={() => setIsQRScannerOpen(true)}
                    className="p-2 bg-white border border-slate-300 rounded-sm text-slate-500 hover:text-[#0055A4] hover:border-[#0055A4] transition-colors"
                    title="Scan QR Code"
                  >
                    <QrCode className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-sm shadow-sm border border-slate-200 overflow-hidden">
                {loaded && !filteredInventory.length && (
                  <p className="py-6 text-sm text-center text-slate-500">
                    {inventory.length
                      ? 'No items match these filters.'
                      : userRole === 'Admin'
                        ? 'No items yet. Go to Settings → Add Items.'
                        : 'No inventory items yet.'}
                  </p>
                )}
                {/* Bulk Actions Bar */}
                {selectedItemIds.size > 0 && userRole === 'Admin' && (
                  <div className="bg-slate-100 border-b border-slate-200 p-3 flex flex-wrap gap-2 items-center justify-between">
                    <span className="text-sm font-bold text-slate-700">
                      {selectedItemIds.size} items selected
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="text-xs bg-emerald-700 text-white font-bold rounded px-3 py-2 disabled:opacity-50"
                        disabled={!eligible.length}
                        onClick={() => setReceiving(eligible)}
                      >
                        Batch restock ({eligible.length})
                      </button>
                      <button
                        onClick={() =>
                          setRfqModal({ isOpen: true, selectedIds: Array.from(selectedItemIds) })
                        }
                        className="px-3 py-1.5 bg-[#0055A4] text-white text-xs font-bold uppercase rounded-sm hover:bg-[#004488]"
                      >
                        Request Quote
                      </button>
                      <button
                        onClick={() => {
                          const selectedItems = inventory.filter((item) => selectedItemIds.has(item.id));
                          setBulkQrModal({ isOpen: true, items: selectedItems });
                        }}
                        className="px-3 py-1.5 bg-slate-700 text-white text-xs font-bold uppercase rounded-sm hover:bg-slate-800 flex items-center gap-2"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        Print Labels
                      </button>
                      <button
                        onClick={() => setDeleteModal({ isOpen: true, itemIds: Array.from(selectedItemIds) })}
                        className="px-3 py-1.5 bg-rose-600 text-white text-xs font-bold uppercase rounded-sm hover:bg-rose-700 flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Selected
                      </button>
                    </div>
                  </div>
                )}

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-500 uppercase tracking-widest">
                        {userRole === 'Admin' && (
                          <th className="p-5 w-12">
                            <input
                              type="checkbox"
                              className="w-4 h-4 rounded-sm border-slate-300 text-[#0055A4] focus:ring-[#0055A4]"
                              checked={
                                filteredInventory.length > 0 &&
                                filteredInventory.every((i) => selectedItemIds.has(i.id))
                              }
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedItemIds(new Set(filteredInventory.map((i) => i.id)));
                                } else {
                                  setSelectedItemIds(new Set());
                                }
                              }}
                            />
                          </th>
                        )}
                        <th className="p-5">Item No</th>
                        <th className="p-5">Description</th>
                        <th className="p-5">Status</th>
                        <th className="p-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredInventory.map((item) => (
                        <tr
                          key={item.id}
                          className={`hover:bg-slate-50 transition-colors group ${selectedItemIds.has(item.id) ? 'bg-slate-50' : ''}`}
                        >
                          {userRole === 'Admin' && (
                            <td className="p-5">
                              <input
                                type="checkbox"
                                className="w-4 h-4 rounded-sm border-slate-300 text-[#0055A4] focus:ring-[#0055A4]"
                                checked={selectedItemIds.has(item.id)}
                                onChange={(e) => {
                                  const newSet = new Set(selectedItemIds);
                                  if (e.target.checked) newSet.add(item.id);
                                  else newSet.delete(item.id);
                                  setSelectedItemIds(newSet);
                                }}
                              />
                            </td>
                          )}
                          <td className="p-5 font-mono text-sm text-slate-500">{item.id}</td>
                          <td className="p-5 text-slate-900 font-medium">
                            <div className="flex items-center gap-2">
                              <span className="text-slate-500" title={item.category}>
                                {getCategoryIcon(item.category)}
                              </span>
                              {item.name}
                            </div>
                          </td>
                          <td className="p-5">{renderStatus(item)}</td>
                          <td className="p-5 text-right">
                            <div className="flex items-center justify-end gap-2 opacity-90 group-hover:opacity-100 transition-opacity">
                              <button
                                onClick={() => handleReportLowStock(item)}
                                disabled={
                                  item.status === 'Low Stock' || item.status === 'Ordering' || isProcessing
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-sm bg-white text-rose-700 hover:bg-rose-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed border border-slate-200"
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span className="hidden lg:inline">Report Low</span>
                              </button>

                              {userRole === 'Admin' && (
                                <>
                                  <button
                                    onClick={() => handleRequestOrderClick(item)}
                                    disabled={item.status === 'Ordering' || isProcessing}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-sm bg-white text-amber-700 hover:bg-amber-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed border border-slate-200"
                                  >
                                    <ShoppingCart className="w-3.5 h-3.5" />
                                    <span className="hidden lg:inline">Order</span>
                                  </button>
                                  <button
                                    onClick={() => handleRestock(item)}
                                    disabled={item.status === 'Normal' || isProcessing}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-sm bg-white text-emerald-700 hover:bg-emerald-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed border border-slate-200"
                                  >
                                    <PackagePlus className="w-3.5 h-3.5" />
                                    <span className="hidden lg:inline">Restock</span>
                                  </button>
                                </>
                              )}
                              <button
                                onClick={() => setQrModal({ isOpen: true, item })}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-sm bg-white text-slate-700 hover:bg-slate-50 transition-colors border border-slate-200"
                                title="Print QR Label"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                              </button>
                              {userRole === 'Admin' && (
                                <button
                                  onClick={() => handleDeleteClick(item)}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-sm bg-white text-slate-700 hover:bg-rose-50 hover:text-rose-600 transition-colors border border-slate-200"
                                  title="Delete Item"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden space-y-3">
                  {filteredInventory.map((item) => (
                    <div
                      key={item.id}
                      className={`bg-white border border-slate-200 rounded-sm overflow-hidden shadow-sm ${selectedItemIds.has(item.id) ? 'ring-1 ring-[#0055A4]' : ''}`}
                    >
                      <div className="p-4 space-y-4">
                        <div className="flex justify-between items-start">
                          <div className="flex items-start gap-3 min-w-0">
                            {userRole === 'Admin' && (
                              <input
                                type="checkbox"
                                className="w-4 h-4 mt-1 rounded-sm border-slate-300 text-[#0055A4] focus:ring-[#0055A4]"
                                checked={selectedItemIds.has(item.id)}
                                onChange={(e) => {
                                  const newSet = new Set(selectedItemIds);
                                  if (e.target.checked) newSet.add(item.id);
                                  else newSet.delete(item.id);
                                  setSelectedItemIds(newSet);
                                }}
                              />
                            )}
                            <div className="min-w-0 break-words">
                              <div className="text-[9px] font-mono font-black text-[#0055A4] uppercase tracking-widest mb-0.5">
                                {item.id}
                              </div>
                              <div className="text-sm font-black uppercase tracking-tight text-slate-900 leading-tight">
                                {item.name}
                              </div>
                            </div>
                          </div>
                          <span className="inline-flex items-center px-1.5 py-0.5 border border-slate-100 text-[8px] font-black uppercase tracking-widest bg-slate-50 text-slate-400">
                            {item.category}
                          </span>
                        </div>

                        <div className="bg-slate-50 border-y border-slate-100 -mx-4 px-4 py-2 flex justify-between items-center">
                          <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest">
                            System Status
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest ${
                              item.status === 'Normal'
                                ? 'text-emerald-600'
                                : item.status === 'Low Stock'
                                  ? 'text-rose-600'
                                  : 'text-[#0055A4]'
                            }`}
                          >
                            {item.status === 'Normal' && <CheckCircle2 className="w-3 h-3" />}
                            {item.status === 'Low Stock' && <AlertTriangle className="w-3 h-3" />}
                            {item.status === 'Ordering' && <PackagePlus className="w-3 h-3" />}
                            {item.status}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            onClick={() => handleReportLowStock(item)}
                            disabled={
                              item.status === 'Low Stock' || item.status === 'Ordering' || isProcessing
                            }
                            className="inline-flex justify-center items-center gap-1.5 px-3 py-2.5 text-[9px] font-black uppercase tracking-widest rounded-sm bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors disabled:opacity-30 border border-rose-100"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Report
                          </button>

                          {userRole === 'Admin' ? (
                            <button
                              onClick={() => handleRequestOrderClick(item)}
                              disabled={item.status === 'Ordering' || isProcessing}
                              className="inline-flex justify-center items-center gap-1.5 px-3 py-2.5 text-[9px] font-black uppercase tracking-widest rounded-sm bg-amber-50 text-amber-700 hover:bg-amber-100 transition-colors disabled:opacity-30 border border-amber-100"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                              Order
                            </button>
                          ) : (
                            <button
                              onClick={() => setQrModal({ isOpen: true, item })}
                              className="inline-flex justify-center items-center gap-1.5 px-3 py-2.5 text-[9px] font-black uppercase tracking-widest rounded-sm bg-slate-50 text-slate-700 hover:bg-slate-100 transition-colors border border-slate-100"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              QR Code
                            </button>
                          )}
                        </div>

                        {userRole === 'Admin' && (
                          <div className="grid grid-cols-3 gap-2">
                            <button
                              onClick={() => handleRestock(item)}
                              disabled={item.status === 'Normal' || isProcessing}
                              className="inline-flex justify-center items-center gap-1.5 px-3 py-2.5 text-[9px] font-black uppercase tracking-widest rounded-sm bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors disabled:opacity-30 border border-emerald-100"
                            >
                              <PackagePlus className="w-3.5 h-3.5" />
                              Restock
                            </button>
                            <button
                              onClick={() => setQrModal({ isOpen: true, item })}
                              className="inline-flex justify-center items-center gap-1.5 px-3 py-2.5 text-[9px] font-black uppercase tracking-widest rounded-sm bg-slate-50 text-slate-700 hover:bg-slate-100 transition-colors border border-slate-100"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              QR
                            </button>
                            <button
                              onClick={() => handleDeleteClick(item)}
                              className="inline-flex justify-center items-center gap-1.5 px-3 py-2.5 text-[9px] font-black uppercase tracking-widest rounded-sm bg-white text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors border border-slate-100"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Del
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : activeTab === 'orders' && userRole === 'Admin' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-3 items-center">
                <select
                  className={control}
                  aria-label="Order status"
                  value={orderStatus}
                  onChange={(e) => setOrderStatus(e.target.value)}
                >
                  <option value="All">All orders</option>
                  <option value="Pending">Pending orders</option>
                  <option value="Completed">Completed orders</option>
                </select>
                <label className="text-sm">
                  Record date{' '}
                  <select className={control} value={days} onChange={(e) => setDays(Number(e.target.value))}>
                    <option value={0}>All time</option>
                    {[30, 90, 365].map((n) => (
                      <option key={n} value={n}>
                        Last {n} days
                      </option>
                    ))}
                  </select>
                </label>
                <span className="text-sm text-slate-600">{visibleOrders.length} records in report</span>
              </div>
              <Suspense fallback={<p>Loading charts…</p>}>
                <OrderAnalysis orderHistory={visibleOrders} />
              </Suspense>

              <div className="bg-white rounded-sm shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-6 border-b border-slate-200 flex justify-between items-center">
                  <h2 className="text-lg font-black uppercase tracking-widest text-slate-900 flex items-center gap-3">
                    <ShoppingCart className="w-5 h-5 text-[#0055A4]" />
                    Order History
                  </h2>
                </div>

                {visibleOrders.length === 0 ? (
                  <div className="p-12 text-center text-slate-500 font-mono text-sm">No matching orders.</div>
                ) : (
                  <>
                    {/* Bulk Actions Bar for Orders */}
                    {selectedOrderIds.size > 0 && userRole === 'Admin' && (
                      <div className="bg-slate-100 border-b border-slate-200 p-3 flex flex-wrap gap-2 items-center justify-between">
                        <span className="text-sm font-bold text-slate-700">
                          {selectedOrderIds.size} orders selected
                        </span>
                        <div className="flex gap-2">
                          <button
                            onClick={() =>
                              setDeleteOrderModal({ isOpen: true, orderIds: Array.from(selectedOrderIds) })
                            }
                            className="px-3 py-1.5 bg-rose-600 text-white text-xs font-bold uppercase rounded-sm hover:bg-rose-700 flex items-center gap-2"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete Selected
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-500 uppercase tracking-widest">
                            {userRole === 'Admin' && (
                              <th className="p-5 w-12">
                                <input
                                  type="checkbox"
                                  className="w-4 h-4 rounded-sm border-slate-300 text-[#0055A4] focus:ring-[#0055A4]"
                                  checked={
                                    visibleOrders.length > 0 &&
                                    visibleOrders.every((o) => selectedOrderIds.has(o.id))
                                  }
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedOrderIds(new Set(visibleOrders.map((o) => o.id)));
                                    } else {
                                      setSelectedOrderIds(new Set());
                                    }
                                  }}
                                />
                              </th>
                            )}
                            <th className="p-5">Order ID</th>
                            <th className="p-5">Date & Time</th>
                            <th className="p-5">Item</th>
                            <th className="p-5">Cost</th>
                            <th className="p-5">Status</th>
                            {userRole === 'Admin' && <th className="p-5 text-right">Actions</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {visibleOrders.map((order) => (
                            <tr
                              key={order.id}
                              className={`hover:bg-slate-50 transition-colors ${selectedOrderIds.has(order.id) ? 'bg-slate-50' : ''}`}
                            >
                              {userRole === 'Admin' && (
                                <td className="p-5 w-12">
                                  <input
                                    type="checkbox"
                                    className="w-4 h-4 rounded-sm border-slate-300 text-[#0055A4] focus:ring-[#0055A4]"
                                    checked={selectedOrderIds.has(order.id)}
                                    onChange={(e) => {
                                      const newSet = new Set(selectedOrderIds);
                                      if (e.target.checked) {
                                        newSet.add(order.id);
                                      } else {
                                        newSet.delete(order.id);
                                      }
                                      setSelectedOrderIds(newSet);
                                    }}
                                  />
                                </td>
                              )}
                              <td
                                title={order.id}
                                className="p-5 font-mono text-sm text-slate-500 max-w-36 truncate"
                              >
                                {order.id}
                              </td>
                              <td className="p-5 text-sm text-slate-500">
                                {order.date.includes('T')
                                  ? new Date(order.date).toLocaleString()
                                  : order.date}
                              </td>
                              <td className="p-5 text-slate-900 font-medium">
                                <div className="flex flex-col">
                                  <span>{order.itemName}</span>
                                  <span className="text-xs text-slate-600">{order.supplierName}</span>
                                  <span className="text-xs font-mono text-slate-500">{order.itemId}</span>
                                </div>
                              </td>
                              <td className="p-5 text-sm text-slate-700 font-mono">
                                <div className="text-xs">
                                  {order.quantity} pcs{' '}
                                  {order.cost != null && <>· ${unitPrice(order.cost, order.quantity)} / pc</>}
                                </div>
                                {order.cost != null ? `$${Number(order.cost).toFixed(2)}` : '-'}
                              </td>
                              <td className="p-5">
                                {order.status === 'Pending' ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs font-bold uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/20">
                                    <AlertCircle className="w-3.5 h-3.5" />
                                    Pending
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    Completed
                                  </span>
                                )}
                              </td>
                              {userRole === 'Admin' && (
                                <td className="p-5 text-right">
                                  <button
                                    onClick={() =>
                                      setDeleteOrderModal({ isOpen: true, orderIds: [order.id] })
                                    }
                                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-sm transition-colors"
                                    title="Delete Order Record"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Cards for Orders */}
                    <div className="md:hidden space-y-3">
                      {visibleOrders.map((order) => (
                        <div
                          key={order.id}
                          className={`bg-white border border-slate-200 rounded-sm overflow-hidden shadow-sm ${selectedOrderIds.has(order.id) ? 'ring-1 ring-[#0055A4]' : ''}`}
                        >
                          <div className="p-4 space-y-4">
                            <div className="flex justify-between items-start">
                              <div className="flex items-start gap-3">
                                {userRole === 'Admin' && (
                                  <input
                                    type="checkbox"
                                    className="w-4 h-4 mt-1 rounded-sm border-slate-300 text-[#0055A4] focus:ring-[#0055A4]"
                                    checked={selectedOrderIds.has(order.id)}
                                    onChange={(e) => {
                                      const newSet = new Set(selectedOrderIds);
                                      if (e.target.checked) newSet.add(order.id);
                                      else newSet.delete(order.id);
                                      setSelectedOrderIds(newSet);
                                    }}
                                  />
                                )}
                                <div>
                                  <div className="text-[9px] font-mono font-black text-[#0055A4] break-all uppercase mb-0.5">
                                    {order.id}
                                  </div>
                                  <div className="text-sm font-black uppercase tracking-tight text-slate-900 leading-tight">
                                    {order.itemName}
                                  </div>
                                  <div className="text-[9px] font-mono text-slate-400 mt-1 uppercase tracking-widest">
                                    REF: {order.itemId}
                                  </div>
                                </div>
                              </div>
                              <div>
                                {order.status === 'Pending' ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-amber-100 text-[8px] font-black uppercase tracking-widest bg-amber-50 text-amber-600">
                                    <AlertCircle className="w-3 h-3" />
                                    Pending
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-emerald-100 text-[8px] font-black uppercase tracking-widest bg-emerald-50 text-emerald-600">
                                    <CheckCircle className="w-3 h-3" />
                                    Completed
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-px bg-slate-100 border border-slate-100 -mx-4">
                              <div className="bg-white p-3">
                                <div className="text-xs font-bold break-words">{order.supplierName}</div>
                                <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-1">
                                  Order Date
                                </div>
                                <div className="text-[11px] font-black text-slate-900">
                                  {order.date.includes('T')
                                    ? new Date(order.date).toLocaleString()
                                    : order.date}
                                </div>
                              </div>
                              <div className="bg-white p-3">
                                <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-1">
                                  Total Cost
                                </div>
                                <div className="text-sm font-mono font-black text-[#0055A4]">
                                  <div className="text-xs">
                                    {order.quantity} pcs{' '}
                                    {order.cost != null && (
                                      <>· ${unitPrice(order.cost, order.quantity)} / pc</>
                                    )}
                                  </div>
                                  {order.cost != null ? `$${Number(order.cost).toFixed(2)}` : '-'}
                                </div>
                              </div>
                            </div>

                            {userRole === 'Admin' && (
                              <div className="pt-1">
                                <button
                                  onClick={() => setDeleteOrderModal({ isOpen: true, orderIds: [order.id] })}
                                  className="w-full inline-flex justify-center items-center gap-1.5 px-3 py-2.5 text-[9px] font-black uppercase tracking-widest rounded-sm bg-white text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors border border-slate-100"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete Record
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : activeTab === 'prices' && userRole === 'Admin' ? (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white p-6 rounded-sm shadow-sm border border-slate-200 gap-4">
                <div>
                  <h2 className="text-xl font-black uppercase tracking-widest text-slate-900 flex items-center gap-3">
                    <DollarSign className="w-6 h-6 text-blue-700" />
                    Price Reference Database
                  </h2>
                  <p className="text-sm text-slate-500 mt-2">
                    Enter a total for the selected number of pieces.
                  </p>
                  <button className={control + ' mt-3'} onClick={exportPrices}>
                    Generate price report
                  </button>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <div className="relative w-full sm:w-64">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <Search className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type="text"
                      placeholder="Search by name or ID..."
                      className="block w-full pl-10 pr-3 py-2 border border-slate-300 rounded-sm leading-5 bg-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#0055A4] focus:border-[#0055A4] sm:text-sm transition-colors"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <button
                    onClick={() => setIsQRScannerOpen(true)}
                    className="p-2 bg-white border border-slate-300 rounded-sm text-slate-500 hover:text-[#0055A4] hover:border-[#0055A4] transition-colors"
                    title="Scan QR Code"
                  >
                    <QrCode className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-sm shadow-sm border border-slate-200 overflow-hidden">
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black text-slate-500 uppercase tracking-widest">
                        <th className="p-5">Item Details</th>
                        <th className="p-5">Current Supplier References</th>
                        <th className="p-5">Update Reference Data</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredInventory.map((item) => {
                        const itemRefs = allPriceReferences.filter((ref) => ref.itemId === item.id);
                        return (
                          <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                            <td className="p-5 align-top">
                              <div className="flex flex-col">
                                <span className="text-[10px] font-mono font-black text-[#0055A4] uppercase tracking-widest mb-1">
                                  {item.id}
                                </span>
                                <span className="text-sm font-black uppercase tracking-tight text-slate-900">
                                  {item.name}
                                </span>
                              </div>
                            </td>
                            <td className="p-5 align-top">
                              {itemRefs.length > 0 ? (
                                <div className="space-y-2">
                                  {itemRefs.map((ref, idx) => (
                                    <div
                                      key={idx}
                                      className="flex justify-between items-center text-sm bg-white border border-slate-200 p-3 rounded-sm"
                                    >
                                      <span className="text-[10px] font-black text-slate-700 uppercase tracking-widest">
                                        {ref.supplierName}
                                      </span>
                                      <span className="font-mono text-[#0055A4] font-black text-sm">
                                        <span>${Number(ref.price).toFixed(2)}</span> / {ref.quantity} pcs · $
                                        {unitPrice(ref.price, ref.quantity)} per pc
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-400 italic font-black uppercase tracking-widest">
                                  No references found
                                </span>
                              )}
                            </td>
                            <td className="p-5 align-top">
                              <form
                                key={String(itemRefs[0]?.updated)}
                                onSubmit={(e) => savePrice(e, item)}
                                className="flex flex-wrap gap-2"
                              >
                                <Pieces initial={itemRefs[0]?.quantity} />
                                <input
                                  name="supplier"
                                  type="text"
                                  placeholder="Supplier Name"
                                  defaultValue={itemRefs.length > 0 ? itemRefs[0].supplierName : ''}
                                  required
                                  className="flex-1 px-3 py-2.5 bg-white border border-slate-200 rounded-sm text-[10px] font-black uppercase tracking-widest focus:outline-none focus:ring-1 focus:ring-[#0055A4] focus:border-transparent placeholder:text-slate-300"
                                />
                                <input
                                  name="price"
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  placeholder="Total ($)"
                                  defaultValue={itemRefs.length > 0 ? itemRefs[0].price : ''}
                                  required
                                  className="w-32 px-3 py-2.5 bg-white border border-slate-200 rounded-sm text-[10px] font-mono font-black focus:outline-none focus:ring-1 focus:ring-[#0055A4] focus:border-transparent placeholder:text-slate-300"
                                />
                                <button
                                  type="submit"
                                  disabled={isProcessing}
                                  className="px-4 py-2.5 bg-[#0055A4] hover:bg-[#004488] text-white text-[10px] font-black uppercase tracking-widest rounded-sm transition-colors disabled:opacity-50"
                                >
                                  Save
                                </button>
                              </form>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards for Price References */}
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredInventory.map((item) => {
                    const itemRefs = allPriceReferences.filter((ref) => ref.itemId === item.id);
                    return (
                      <div key={item.id} className="p-4 space-y-4">
                        <div>
                          <div className="text-[9px] font-mono font-black text-[#0055A4] uppercase tracking-widest mb-0.5">
                            {item.id}
                          </div>
                          <div className="text-sm font-black uppercase tracking-tight text-slate-900 leading-tight">
                            {item.name}
                          </div>
                        </div>

                        <div className="bg-slate-50 p-3 border border-slate-100 -mx-4">
                          <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-2">
                            Current References
                          </div>
                          {itemRefs.length > 0 ? (
                            <div className="space-y-2">
                              {itemRefs.map((ref, idx) => (
                                <div
                                  key={idx}
                                  className="flex justify-between items-center text-sm bg-white border border-slate-100 p-2"
                                >
                                  <span className="font-black text-slate-700 uppercase tracking-widest text-[9px]">
                                    {ref.supplierName}
                                  </span>
                                  <span className="font-mono text-[#0055A4] font-black text-xs">
                                    <span>${Number(ref.price).toFixed(2)}</span> / {ref.quantity} pcs · $
                                    {unitPrice(ref.price, ref.quantity)} per pc
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[9px] text-slate-400 italic font-black uppercase tracking-widest">
                              No references found
                            </span>
                          )}
                        </div>

                        <div>
                          <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-2">
                            Update Reference
                          </div>
                          <form
                            key={String(itemRefs[0]?.updated)}
                            onSubmit={(e) => savePrice(e, item)}
                            className="flex flex-col gap-2"
                          >
                            <Pieces initial={itemRefs[0]?.quantity} />
                            <input
                              name="supplier"
                              type="text"
                              placeholder="Supplier Name"
                              defaultValue={itemRefs.length > 0 ? itemRefs[0].supplierName : ''}
                              required
                              className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-sm text-[10px] font-black uppercase tracking-widest focus:outline-none focus:ring-1 focus:ring-[#0055A4] focus:border-transparent placeholder:text-slate-300"
                            />
                            <div className="flex gap-2">
                              <input
                                name="price"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="Total ($)"
                                defaultValue={itemRefs.length > 0 ? itemRefs[0].price : ''}
                                required
                                className="flex-1 px-3 py-2.5 bg-white border border-slate-200 rounded-sm text-[10px] font-mono font-black focus:outline-none focus:ring-1 focus:ring-[#0055A4] focus:border-transparent placeholder:text-slate-300"
                              />
                              <button
                                type="submit"
                                disabled={isProcessing}
                                className="px-4 py-2.5 bg-[#0055A4] hover:bg-[#004488] text-white text-[10px] font-black uppercase tracking-widest rounded-sm transition-colors disabled:opacity-50"
                              >
                                Save
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : activeTab === 'settings' && userRole === 'Admin' ? (
            <div className="max-w-2xl mx-auto mt-8 space-y-6">
              <SupplierManagement suppliers={suppliers} onUpdate={fetchData} />

              {/* Bulk Add Section */}
              <div className="bg-white rounded-sm shadow-sm border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 border-b border-slate-200 px-6 py-4">
                  <h2 className="text-sm font-black uppercase tracking-widest text-slate-900 flex items-center gap-3">
                    <Plus className="w-4 h-4 text-[#0055A4]" />
                    Add Items
                  </h2>
                </div>
                <div className="p-8">
                  <form onSubmit={handleBulkAdd} className="space-y-6">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-4">
                        Target Category
                      </label>
                      <div className="grid grid-cols-3 gap-3">
                        {(['Mechanical', 'Pneumatic', 'Electrical'] as Category[]).map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setSelectedCategory(cat)}
                            className={`flex flex-col items-center justify-center gap-3 p-4 rounded-sm border transition-all ${selectedCategory === cat ? 'bg-[#0055A4] border-[#0055A4] text-white shadow-lg shadow-[#0055A4]/20' : 'bg-slate-50 border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600'}`}
                          >
                            {getCategoryIcon(cat, 'w-5 h-5')}
                            <span className="text-[9px] font-black uppercase tracking-widest">{cat}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">
                        Batch Input (One Entry Per Line)
                      </label>
                      <textarea
                        value={bulkItemsText}
                        onChange={(e) => setBulkItemsText(e.target.value)}
                        placeholder="e.g. CS-M8000 CASSETTE&#10;RD-M8000 DERAILLEUR&#10;FC-M8000 CRANKSET"
                        className="w-full px-4 py-3 bg-slate-50 text-slate-900 border border-slate-300 rounded-sm focus:ring-1 focus:ring-[#0055A4] focus:border-[#0055A4] outline-none transition-all min-h-[140px] resize-y font-mono text-sm placeholder:text-slate-300"
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isProcessing}
                      className="w-full inline-flex justify-center items-center gap-3 px-4 py-4 text-[11px] font-black uppercase tracking-widest text-white bg-[#0055A4] rounded-sm hover:bg-[#004488] transition-all active:scale-[0.99] disabled:opacity-50"
                    >
                      <Plus className="w-4 h-4" />
                      {isProcessing ? 'Processing...' : 'Add Items'}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          ) : null}
        </main>

        {/* QR Code Modal */}
        {qrModal.isOpen && qrModal.item && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white border border-slate-200 rounded-sm shadow-2xl max-w-sm w-full p-8 relative text-center">
              <button
                onClick={() => setQrModal({ isOpen: false, item: null })}
                className="absolute top-4 right-4 text-slate-500 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="bg-slate-50 p-6 rounded-sm border border-slate-100 inline-block mb-6">
                <QRCodeCanvas
                  ref={qrCanvas}
                  value={`${window.location.origin}/api/quick-report/${encodeURIComponent(qrModal.item.id)}`}
                  size={200}
                  level="H"
                  includeMargin={true}
                />
              </div>
              <h3 className="text-lg font-black uppercase tracking-widest text-slate-900 mb-2">
                Report QR Code
              </h3>
              <p className="text-xs text-slate-500 mb-6 uppercase tracking-widest font-bold break-words">
                {qrModal.item.id} — {qrModal.item.name}
              </p>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                Scan this code to review and confirm a low-stock report.
              </p>
              <div className="mt-8 pt-6 border-t border-slate-100">
                <button
                  onClick={() => {
                    const canvas = qrCanvas.current;
                    if (canvas) {
                      const compositeCanvas = document.createElement('canvas');
                      const ctx = compositeCanvas.getContext('2d');
                      if (ctx) {
                        compositeCanvas.width = canvas.width;
                        compositeCanvas.height = canvas.height + 60;
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, compositeCanvas.width, compositeCanvas.height);
                        ctx.drawImage(canvas, 0, 0);
                        ctx.fillStyle = '#0f172a';
                        ctx.font = 'bold 16px monospace';
                        ctx.textAlign = 'center';
                        ctx.fillText(qrModal.item?.id || '', compositeCanvas.width / 2, canvas.height + 24);
                        ctx.font = '14px sans-serif';
                        ctx.fillText(
                          (qrModal.item?.name || '').substring(0, 30),
                          compositeCanvas.width / 2,
                          canvas.height + 46,
                        );

                        const url = compositeCanvas.toDataURL('image/png');
                        const link = document.createElement('a');
                        link.download = `QR_${qrModal.item?.id}.png`;
                        link.href = url;
                        link.click();
                        toast.success('QR code image downloaded.');
                      }
                    }
                  }}
                  className="w-full px-5 py-3 text-[10px] font-black uppercase tracking-widest text-white bg-[#0055A4] hover:bg-[#004488] rounded-sm transition-colors flex items-center justify-center gap-2"
                >
                  <FileText className="w-3 h-3" />
                  Export QR Image
                </button>
              </div>
            </div>
          </div>
        )}

        {receiving.length > 0 && userRole === 'Admin' && (
          <Restock
            items={receiving}
            orders={orderHistory}
            prices={allPriceReferences}
            close={() => setReceiving([])}
            refresh={fetchData}
            done={() => {
              setReceiving([]);
              setSelectedItemIds(new Set());
            }}
          />
        )}
        {developer && (
          <Developer
            close={() => setDeveloper(false)}
            saved={(_name, reset) => {
              if (reset) signOut();
            }}
          />
        )}
        {showAdminPinModal && (
          <AdminPinModal
            isOpen
            onClose={() => setShowAdminPinModal(false)}
            onSuccess={(name) => {
              setAdminName(name);
              setUserRole('Admin');
              setActiveTab('inventory');
              setShowAdminPinModal(false);
              toast.success('Admin access granted.');
            }}
          />
        )}

        {/* QR Scanner Modal */}
        {isQRScannerOpen && (
          <Suspense fallback={<p>Loading scanner…</p>}>
            <QRScannerModal
              isOpen
              onClose={() => setIsQRScannerOpen(false)}
              onScanSuccess={handleQRScanSuccess}
            />
          </Suspense>
        )}

        {/* Scanned Report Modal */}
        {showScannedReportModal && scannedReportItem && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white border border-slate-200 rounded-sm shadow-2xl max-w-sm w-full p-6 relative max-h-full overflow-y-auto break-words text-center">
              {scannedReportItem.status === 'Ordering' ? (
                <>
                  <div className="w-16 h-16 rounded-full bg-blue-50 border border-blue-200 text-[#0055A4] flex items-center justify-center mx-auto mb-4">
                    <PackagePlus className="w-8 h-8" />
                  </div>
                  <h2 className="text-xl font-black uppercase tracking-widest text-slate-900 mb-2">
                    Item is on Order
                  </h2>
                  <p className="text-slate-600 mb-6">
                    <strong>{scannedReportItem.name}</strong> is already being ordered and will arrive soon.
                  </p>
                  <div className="flex flex-col gap-3">
                    <button
                      onClick={() => {
                        setShowScannedReportModal(false);
                        setIsQRScannerOpen(true);
                      }}
                      className="w-full px-4 py-3 text-sm font-bold uppercase tracking-wider text-white bg-[#0055A4] hover:bg-[#004488] rounded-sm transition-colors flex items-center justify-center gap-2"
                    >
                      <QrCode className="w-4 h-4" />
                      Scan Another Item
                    </button>
                    <button
                      onClick={() => setShowScannedReportModal(false)}
                      className="w-full px-4 py-2 text-sm font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700 hover:bg-slate-50 rounded-sm transition-colors"
                    >
                      Close
                    </button>
                  </div>
                </>
              ) : scannedReportItem.status === 'Low Stock' && scannedReportStatus === 'confirm' ? (
                <>
                  <div className="w-16 h-16 rounded-full bg-amber-50 border border-amber-200 text-amber-500 flex items-center justify-center mx-auto mb-4">
                    <AlertTriangle className="w-8 h-8" />
                  </div>
                  <h2 className="text-xl font-black uppercase tracking-widest text-slate-900 mb-2">
                    Already Reported
                  </h2>
                  <p className="text-slate-600 mb-6">
                    <strong>{scannedReportItem.name}</strong> has already been reported as low stock.
                  </p>
                  <div className="flex flex-col gap-3">
                    <button
                      onClick={() => {
                        setShowScannedReportModal(false);
                        setIsQRScannerOpen(true);
                      }}
                      className="w-full px-4 py-3 text-sm font-bold uppercase tracking-wider text-white bg-[#0055A4] hover:bg-[#004488] rounded-sm transition-colors flex items-center justify-center gap-2"
                    >
                      <QrCode className="w-4 h-4" />
                      Scan Another Item
                    </button>
                    <button
                      onClick={() => setShowScannedReportModal(false)}
                      className="w-full px-4 py-2 text-sm font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700 hover:bg-slate-50 rounded-sm transition-colors"
                    >
                      Close
                    </button>
                  </div>
                </>
              ) : scannedReportStatus === 'confirm' ? (
                <>
                  <div className="w-16 h-16 rounded-full bg-amber-50 border border-amber-200 text-amber-500 flex items-center justify-center mx-auto mb-4">
                    <AlertTriangle className="w-8 h-8" />
                  </div>
                  <h2 className="text-xl font-black uppercase tracking-widest text-slate-900 mb-2">
                    Report Low Stock?
                  </h2>
                  <p className="text-slate-600 mb-6">
                    Are you sure you want to report <strong>{scannedReportItem.name}</strong> (
                    {scannedReportItem.id}) as low stock?
                  </p>
                  <div className="flex gap-3">
                    <button
                      onClick={() => setScannedReportStatus('cancelled')}
                      className="flex-1 px-4 py-2 text-sm font-bold uppercase tracking-wider text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={async () => {
                        if (await handleReportLowStock(scannedReportItem)) setScannedReportStatus('success');
                      }}
                      disabled={isProcessing}
                      className="flex-1 px-4 py-2 text-sm font-bold uppercase tracking-wider text-white bg-amber-500 hover:bg-amber-600 rounded-sm transition-colors disabled:opacity-50"
                    >
                      {isProcessing ? 'Reporting...' : 'Confirm'}
                    </button>
                  </div>
                </>
              ) : scannedReportStatus === 'success' ? (
                <>
                  <div className="w-16 h-16 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-500 flex items-center justify-center mx-auto mb-4">
                    <CheckCircle className="w-8 h-8" />
                  </div>
                  <h2 className="text-xl font-black uppercase tracking-widest text-slate-900 mb-2">
                    Reported!
                  </h2>
                  <p className="text-slate-600 mb-6">
                    <strong>{scannedReportItem.name}</strong> has been marked as low stock.
                  </p>
                  <div className="flex flex-col gap-3">
                    <button
                      onClick={() => {
                        setShowScannedReportModal(false);
                        setIsQRScannerOpen(true);
                      }}
                      className="w-full px-4 py-3 text-sm font-bold uppercase tracking-wider text-white bg-[#0055A4] hover:bg-[#004488] rounded-sm transition-colors flex items-center justify-center gap-2"
                    >
                      <QrCode className="w-4 h-4" />
                      Scan Another Item
                    </button>
                    <button
                      onClick={() => setShowScannedReportModal(false)}
                      className="w-full px-4 py-2 text-sm font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700 hover:bg-slate-50 rounded-sm transition-colors"
                    >
                      Close
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-16 h-16 rounded-full bg-slate-50 border border-slate-200 text-slate-500 flex items-center justify-center mx-auto mb-4">
                    <X className="w-8 h-8" />
                  </div>
                  <h2 className="text-xl font-black uppercase tracking-widest text-slate-900 mb-2">
                    Cancelled
                  </h2>
                  <p className="text-slate-600 mb-6">Low stock reporting was cancelled.</p>
                  <div className="flex flex-col gap-3">
                    <button
                      onClick={() => {
                        setShowScannedReportModal(false);
                        setIsQRScannerOpen(true);
                      }}
                      className="w-full px-4 py-3 text-sm font-bold uppercase tracking-wider text-white bg-[#0055A4] hover:bg-[#004488] rounded-sm transition-colors flex items-center justify-center gap-2"
                    >
                      <QrCode className="w-4 h-4" />
                      Scan Another Item
                    </button>
                    <button
                      onClick={() => setShowScannedReportModal(false)}
                      className="w-full px-4 py-2 text-sm font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700 hover:bg-slate-50 rounded-sm transition-colors"
                    >
                      Close
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {deleteModal.isOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white border border-slate-200 rounded-sm shadow-2xl max-w-sm w-full p-6 relative max-h-full overflow-y-auto break-words">
              <button
                onClick={() => setDeleteModal({ isOpen: false, itemIds: [] })}
                className="absolute top-4 right-4 text-slate-500 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              <h3 className="text-lg font-black uppercase tracking-widest text-slate-900 mb-2 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-500" />
                Confirm Deletion
              </h3>
              <p className="text-sm text-slate-500 mb-8">
                Are you sure you want to permanently delete{' '}
                {deleteModal.itemIds.length > 1 ? `these ${deleteModal.itemIds.length} items` : 'this item'}{' '}
                from the system? This action cannot be undone.
              </p>
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setDeleteModal({ isOpen: false, itemIds: [] })}
                  className="px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-slate-500 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmDelete}
                  disabled={isProcessing}
                  className="px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-white bg-rose-600 hover:bg-rose-700 rounded-sm transition-colors disabled:opacity-50"
                >
                  {isProcessing ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Order Modal */}
        {userRole === 'Admin' && orderModal.isOpen && orderModal.item && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white border border-slate-200 rounded-sm shadow-2xl max-w-sm w-full p-6 relative max-h-full overflow-y-auto break-words">
              <button
                disabled={isProcessing}
                onClick={() => setOrderModal(emptyOrder)}
                className="absolute top-4 right-4 text-slate-500 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              <h3 className="text-lg font-black uppercase tracking-widest text-slate-900 mb-2 flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-[#0055A4]" />
                Place Order
              </h3>
              <p className="text-sm text-slate-500 mb-6">
                Ordering: <span className="font-bold text-slate-900">{orderModal.item.name}</span>
              </p>
              <form onSubmit={confirmOrder} className="space-y-4">
                {orderModal.priceReferences.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">
                      Price Reference
                    </label>
                    <select
                      className="w-full px-4 py-3 bg-slate-50 text-slate-900 border border-slate-200 rounded-sm focus:ring-1 focus:ring-[#0055A4] focus:border-[#0055A4] outline-none transition-all font-mono text-sm"
                      aria-label="Price reference"
                      value={selectedReference < 0 ? '' : selectedReference}
                      onChange={(e) => {
                        const ref = orderModal.priceReferences[parseInt(e.target.value)];
                        if (!ref) setOrderModal((prev) => ({ ...prev, cost: '' }));
                        if (ref) {
                          setOrderModal((prev) => ({
                            ...prev,
                            supplierName: ref.supplierName,
                            cost: ref.price.toString(),
                            quantity: String(ref.quantity),
                          }));
                        }
                      }}
                    >
                      <option value="">Skip price / enter manually</option>
                      {orderModal.priceReferences.map((ref, index) => (
                        <option key={index} value={index}>
                          {ref.supplierName} - ${ref.price} / {ref.quantity} pcs
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <datalist id="order-suppliers">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                  <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">
                    Supplier Name
                  </label>
                  <input
                    type="text"
                    list="order-suppliers"
                    maxLength={255}
                    aria-label="Supplier name"
                    value={orderModal.supplierName}
                    onChange={(e) => setOrderModal((prev) => ({ ...prev, supplierName: e.target.value }))}
                    className="w-full px-4 py-3 bg-slate-50 text-slate-900 border border-slate-200 rounded-sm focus:ring-1 focus:ring-[#0055A4] focus:border-[#0055A4] outline-none transition-all font-mono text-sm"
                    required
                  />
                </div>
                <Pieces
                  value={orderModal.quantity}
                  onChange={(quantity) => setOrderModal((prev) => ({ ...prev, quantity }))}
                />
                <div>
                  <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">
                    Total cost (optional)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    aria-label="Cost of purchase"
                    value={orderModal.cost}
                    onChange={(e) => setOrderModal((prev) => ({ ...prev, cost: e.target.value }))}
                    className="w-full px-4 py-3 bg-slate-50 text-slate-900 border border-slate-200 rounded-sm focus:ring-1 focus:ring-[#0055A4] focus:border-[#0055A4] outline-none transition-all font-mono text-sm"
                    placeholder="Leave blank to keep the previous reference"
                  />
                </div>
                <div className="flex justify-end gap-3 pt-4">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => setOrderModal(emptyOrder)}
                    className="px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-slate-500 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-white bg-[#0055A4] hover:bg-[#004488] rounded-sm transition-colors disabled:opacity-50"
                  >
                    {isProcessing ? 'Processing...' : 'Confirm Order'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Tutorial Modal */}
        {tutorialModal.isOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white border border-slate-200 rounded-sm shadow-2xl max-w-2xl w-full p-6 relative max-h-[90vh] flex flex-col">
              <button
                onClick={() => setTutorialModal({ isOpen: false, view: 'User' })}
                className="absolute top-4 right-4 text-slate-500 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-6">
                <div className="bg-[#0055A4] p-2 rounded-sm">
                  <HelpCircle className="w-5 h-5 text-white" />
                </div>
                <h2 className="text-xl font-black uppercase tracking-widest text-slate-900">
                  System Tutorial
                </h2>
              </div>

              <div className="flex gap-2 mb-6 border-b border-slate-200 pb-4">
                <button
                  onClick={() => setTutorialModal((prev) => ({ ...prev, view: 'User' }))}
                  className={`px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors flex items-center gap-2 ${tutorialModal.view === 'User' ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  <User className="w-4 h-4" /> User Guide
                </button>
                <button
                  onClick={() => setTutorialModal((prev) => ({ ...prev, view: 'Admin' }))}
                  className={`px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors flex items-center gap-2 ${tutorialModal.view === 'Admin' ? 'bg-[#0055A4] text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  <Shield className="w-4 h-4" /> Admin Guide
                </button>
              </div>

              <div className="overflow-y-auto pr-2 space-y-6 flex-1 custom-scrollbar">
                {tutorialModal.view === 'User' ? (
                  <>
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-sm">
                      <h3 className="text-sm font-bold uppercase tracking-widest text-slate-900 mb-2 flex items-center gap-2">
                        <span className="bg-slate-700 text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">
                          1
                        </span>
                        Viewing Inventory
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Browse the current stock of mechanical, pneumatic, and electrical components. Use the
                        search bar at the top to find specific items by name or ID quickly. You can also
                        filter by category using the dropdown menu.
                      </p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-sm">
                      <h3 className="text-sm font-bold uppercase tracking-widest text-slate-900 mb-2 flex items-center gap-2">
                        <span className="bg-slate-700 text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">
                          2
                        </span>
                        Reporting Low Stock
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        If you notice an item is running low on the shelf, click the yellow{' '}
                        <AlertTriangle className="w-4 h-4 inline text-amber-500 mx-1" />{' '}
                        <strong>Report Low</strong> button next to the item. This saves the report and sends
                        an alert if Power Automate is configured.
                      </p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-sm">
                      <h3 className="text-sm font-bold uppercase tracking-widest text-slate-900 mb-2 flex items-center gap-2">
                        <span className="bg-slate-700 text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">
                          3
                        </span>
                        Quick Scan (QR Codes)
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Physical bins may have QR codes attached. Scanning a QR code with your mobile device
                        will instantly bring up the item's details and trigger a low-stock report without
                        needing to search the system manually.
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-sm">
                      <h3 className="text-sm font-bold uppercase tracking-widest text-[#0055A4] mb-2 flex items-center gap-2">
                        <span className="bg-[#0055A4] text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">
                          1
                        </span>
                        Managing Inventory
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Open Settings → Add Items and enter one item per line. To remove an item, complete or
                        cancel any pending order first.
                      </p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-sm">
                      <h3 className="text-sm font-bold uppercase tracking-widest text-[#0055A4] mb-2 flex items-center gap-2">
                        <span className="bg-[#0055A4] text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">
                          2
                        </span>
                        Restocking Items
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Choose Order to record a purchase. Enter a supplier and optionally a price. Choose
                        Restock when the delivery arrives. Select multiple items for batch restocking. Normal
                        items are excluded.
                      </p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-sm">
                      <h3 className="text-sm font-bold uppercase tracking-widest text-[#0055A4] mb-2 flex items-center gap-2">
                        <span className="bg-[#0055A4] text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">
                          3
                        </span>
                        Batch Operations
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Use the "Batch Import" feature to upload multiple items at once by pasting a list of
                        names. You can also select multiple items using the checkboxes in the table to perform
                        bulk deletions.
                      </p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-sm">
                      <h3 className="text-sm font-bold uppercase tracking-widest text-[#0055A4] mb-2 flex items-center gap-2">
                        <span className="bg-[#0055A4] text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">
                          4
                        </span>
                        Order Analysis
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Navigate to the <strong>Orders</strong> tab to view the full purchase history,
                        including supplier names and optional prices. Filter by status and record date to
                        update the statistics, history and CSV report.
                      </p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-sm">
                      <h3 className="text-sm font-bold uppercase tracking-widest text-[#0055A4] mb-2 flex items-center gap-2">
                        <span className="bg-[#0055A4] text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">
                          5
                        </span>
                        System Settings
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Open Developer to configure Power Automate. Weekly reports run when the app is open
                        Monday at 8 AM.
                      </p>
                    </div>
                  </>
                )}
              </div>

              <div className="mt-6 pt-4 border-t border-slate-200 flex justify-end">
                <button
                  onClick={() => setTutorialModal({ isOpen: false, view: 'User' })}
                  className="px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-white bg-slate-900 hover:bg-slate-800 rounded-sm transition-colors"
                >
                  Close Tutorial
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Order Modal */}
        {deleteOrderModal.isOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 print:hidden">
            <div className="bg-white border border-slate-200 rounded-sm shadow-2xl max-w-sm w-full p-6 relative max-h-full overflow-y-auto break-words">
              <button
                onClick={() => setDeleteOrderModal({ isOpen: false, orderIds: [] })}
                className="absolute top-4 right-4 text-slate-500 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              <h3 className="text-lg font-black uppercase tracking-widest text-slate-900 mb-2 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-600" />
                Delete Order{deleteOrderModal.orderIds.length > 1 ? 's' : ''}
              </h3>
              <p className="text-slate-600 text-sm mb-6 leading-relaxed">
                Are you sure you want to delete{' '}
                {deleteOrderModal.orderIds.length > 1
                  ? `these ${deleteOrderModal.orderIds.length} order records`
                  : 'this order record'}
                ? This action cannot be undone. Deleting a pending order cancels it and restores the previous
                stock status. Saved supplier prices are kept.
              </p>
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setDeleteOrderModal({ isOpen: false, orderIds: [] })}
                  className="px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-slate-500 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmDeleteOrder}
                  disabled={isProcessing}
                  className="px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-white bg-rose-600 hover:bg-rose-700 rounded-sm transition-colors disabled:opacity-50"
                >
                  {isProcessing ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bulk QR Print Preview Modal */}
        {bulkQrModal.isOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 print:hidden">
            <div className="bg-white border border-slate-200 rounded-sm shadow-2xl max-w-4xl w-full p-6 relative max-h-[90vh] flex flex-col">
              <button
                onClick={() => setBulkQrModal({ isOpen: false, items: [] })}
                className="absolute top-4 right-4 text-slate-500 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-6">
                <div className="bg-[#0055A4] p-2 rounded-sm">
                  <Printer className="w-5 h-5 text-white" />
                </div>
                <h2 className="text-xl font-black uppercase tracking-widest text-slate-900">
                  Print QR Labels
                </h2>
              </div>

              <div className="overflow-y-auto flex-1 custom-scrollbar bg-slate-50 p-6 rounded-sm border border-slate-200">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-6">
                  {bulkQrModal.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col items-center text-center bg-white p-4 rounded-sm shadow-sm border border-slate-100"
                    >
                      <QRCodeCanvas
                        value={`${window.location.origin}/api/quick-report/${encodeURIComponent(item.id)}`}
                        size={100}
                        level="H"
                        includeMargin={true}
                      />
                      <div className="mt-2 font-mono font-bold text-[10px]">{item.id}</div>
                      <div className="text-[9px] uppercase tracking-wider max-w-[100px] truncate text-slate-500">
                        {item.name}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-200 flex justify-between items-center">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">
                  {bulkQrModal.items.length} Labels Selected
                </span>
                <div className="flex gap-3">
                  <button
                    onClick={() => setBulkQrModal({ isOpen: false, items: [] })}
                    className="px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-slate-500 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-white bg-[#0055A4] hover:bg-[#004488] rounded-sm transition-colors flex items-center gap-2"
                  >
                    <Printer className="w-4 h-4" /> Print Labels
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Print-Only View for Bulk QR Labels */}
      <div className="hidden print:block bg-white text-black p-8">
        {bulkQrModal.isOpen && (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-x-4 gap-y-8">
            {bulkQrModal.items.map((item) => (
              <div key={item.id} className="flex flex-col items-center text-center break-inside-avoid">
                <QRCodeCanvas
                  value={`${window.location.origin}/api/quick-report/${encodeURIComponent(item.id)}`}
                  size={120}
                  level="H"
                  includeMargin={true}
                />
                <div className="mt-1 font-mono font-bold text-[12px]">{item.id}</div>
                <div className="text-[10px] uppercase tracking-wider max-w-[120px] truncate">{item.name}</div>
              </div>
            ))}
          </div>
        )}
      </div>
      <RFQModal
        isOpen={rfqModal.isOpen}
        onClose={() => setRfqModal({ isOpen: false, selectedIds: [] })}
        selectedIds={rfqModal.selectedIds}
        suppliers={suppliers}
        inventory={inventory}
      />
    </>
  );
}
