// Adds sample customers, suppliers, stock top-ups and 30 days of bills to the demo store,
// through the same API the apps use. Safe to re-run: bills use fixed IDs and customers and
// suppliers are skipped when they already exist.
//
// Usage (Node 22):
//   DEMO_BASE_URL=https://storepilot.veinbit.com/api/v1 \
//   DEMO_BUSINESS_CODE=demo DEMO_OWNER_EMAIL=... DEMO_OWNER_PASSWORD=... \
//   node scripts/seed-demo-activity.mjs
import { createHash } from 'node:crypto';

const base = process.env.DEMO_BASE_URL ?? 'http://localhost:3000/api/v1';
const businessCode = process.env.DEMO_BUSINESS_CODE ?? 'demo';
const email = process.env.DEMO_OWNER_EMAIL;
const password = process.env.DEMO_OWNER_PASSWORD;
if (!email || !password) throw new Error('Set DEMO_OWNER_EMAIL and DEMO_OWNER_PASSWORD');

// Deterministic pseudo-random numbers, so a re-run makes the same bills.
let seed = 20260101;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (items) => items[Math.floor(rand() * items.length)];
const uuidFrom = (text) => {
  const hex = createHash('sha256').update(text).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const cents = (value) => Math.round(value * 100);
const money = (paise) => (paise / 100).toFixed(2);

async function call(method, path, token, body) {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}: ${text.slice(0, 300)}`);
  return data;
}

const login = await call('POST', '/auth/login', null, { businessCode, email, password });
const token = login.accessToken;
const me = login.user;
const branchId = (await call('GET', '/branches', token)).items?.[0]?.id ?? me.branchId;
if (!branchId) throw new Error('Could not find the demo branch');

const products = [];
for (let cursor; ; ) {
  const page = await call('GET', `/sync/products?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, token);
  products.push(...page.items);
  if (!page.hasMore) break;
  cursor = page.nextCursor;
}
const sellable = products.filter((p) => p.isActive && !p.trackBatches);
console.log(`products: ${sellable.length}`);

// 1. Customers and suppliers (skipped when the name already exists).
const customerNames = ['Asha Nair', 'Ravi Kumar', 'Meena Stores', 'Vikram Rao', 'Lakshmi Traders', 'Arun Menon'];
const supplierNames = ['Green Valley Farms', 'Metro Wholesale', 'Sunrise Distributors'];
const existing = async (path) => new Set(((await call('GET', path, token)).items ?? []).map((row) => row.name));
const haveCustomers = await existing('/customers?limit=100');
for (const name of customerNames) {
  if (haveCustomers.has(name)) continue;
  await call('POST', '/customers', token, { name, phone: `9${Math.floor(100000000 + rand() * 899999999)}`, creditLimit: '5000.00' });
}
const haveSuppliers = await existing('/suppliers?limit=100');
for (const name of supplierNames) {
  if (haveSuppliers.has(name)) continue;
  await call('POST', '/suppliers', token, { name });
}
const customers = (await call('GET', '/customers?limit=100', token)).items.filter((c) => customerNames.includes(c.name));
console.log(`customers: ${customers.length}, suppliers: ${supplierNames.length}`);

// 2. Stock top-up (opening entries dated 30 days back) and bills over the last 30 days.
const now = Date.now();
const day = 24 * 60 * 60 * 1000;
const entries = [];
for (const product of sellable) {
  entries.push({
    clientUuid: uuidFrom(`opening:${product.id}`),
    entityType: 'stock_adjustment',
    payload: {
      clientUuid: uuidFrom(`opening:${product.id}`),
      productId: product.id,
      branchId,
      type: 'OPENING',
      quantityDelta: '100.000',
      note: 'Demo opening stock',
      createdAt: new Date(now - 30 * day).toISOString(),
    },
  });
}

const BILLS = 70;
for (let n = 1; n <= BILLS; n++) {
  const createdAt = new Date(now - rand() * 30 * day).toISOString();
  const lines = [];
  const lineCount = 1 + Math.floor(rand() * 4);
  for (let i = 0; i < lineCount; i++) {
    const product = pick(sellable);
    const qty = 1 + Math.floor(rand() * 3);
    const price = cents(Number(product.sellingPrice));
    const rate = Number(product.gstRate);
    const total = qty * price;
    const tax = Math.round((total * rate) / (100 + rate));
    lines.push({
      productId: product.id,
      quantity: `${qty}.000`,
      unitPrice: money(price),
      discount: '0.00',
      gstRate: Number(product.gstRate).toFixed(2),
      taxAmount: money(tax),
      lineTotal: money(total),
      _total: total,
      _tax: tax,
    });
  }
  const grand = lines.reduce((sum, l) => sum + l._total, 0);
  const taxTotal = lines.reduce((sum, l) => sum + l._tax, 0);
  const useCredit = customers.length > 0 && n % 7 === 0;
  const customer = useCredit ? pick(customers) : null;
  const payments = useCredit
    ? [
        { method: 'CASH', amount: money(Math.floor(grand / 2)) },
        { method: 'CREDIT', amount: money(grand - Math.floor(grand / 2)) },
      ]
    : [{ method: pick(['CASH', 'UPI', 'CARD']), amount: money(grand) }];
  entries.push({
    clientUuid: uuidFrom(`bill:${n}`),
    entityType: 'sale',
    payload: {
      clientUuid: uuidFrom(`bill:${n}`),
      billNumber: `MAIN-DEMO-${String(n).padStart(4, '0')}`,
      branchId,
      cashierId: me.id,
      customerId: customer?.id ?? null,
      deviceId: 'demo-seed',
      createdAt,
      subtotal: money(grand),
      discountTotal: '0.00',
      taxTotal: money(taxTotal),
      roundOff: '0.00',
      grandTotal: money(grand),
      lines: lines.map(({ _total, _tax, ...line }) => line),
      payments,
    },
  });
}

// 3. Push in batches of 100, the server's limit.
const outcomes = {};
for (let i = 0; i < entries.length; i += 100) {
  const result = await call('POST', '/sync/push', token, { deviceId: 'demo-seed', entries: entries.slice(i, i + 100) });
  for (const row of result.results ?? result.entries ?? []) {
    const key = row.status ?? row.result ?? 'unknown';
    outcomes[key] = (outcomes[key] ?? 0) + 1;
  }
}
console.log('push outcomes:', outcomes);
console.log(`done. bills sent: ${BILLS}, stock entries: ${sellable.length}`);
