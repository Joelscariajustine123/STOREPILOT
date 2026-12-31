/**
 * System RBAC catalogue. Idempotent: safe to run on every deploy.
 * Permission keys follow "<area>:<action>" and are enforced in Phase 3.
 */
export const PERMISSIONS: ReadonlyArray<{ key: string; description: string }> = [
  { key: 'business:manage', description: 'Manage business profile and settings' },
  { key: 'branch:manage', description: 'Create and edit branches' },
  { key: 'user:manage', description: 'Create, edit and deactivate users' },
  { key: 'product:read', description: 'View products and prices' },
  { key: 'product:write', description: 'Create and edit products and prices' },
  { key: 'inventory:read', description: 'View stock levels and movements' },
  { key: 'inventory:adjust', description: 'Adjust stock, record damages' },
  { key: 'billing:create', description: 'Create sales and take payments' },
  { key: 'billing:cancel', description: 'Cancel bills' },
  { key: 'billing:return', description: 'Process sales returns and refunds' },
  { key: 'purchase:write', description: 'Create purchase orders and invoices' },
  { key: 'supplier:write', description: 'Manage suppliers and supplier payments' },
  { key: 'customer:write', description: 'Manage customers, credit and collections' },
  { key: 'expense:write', description: 'Record expenses and cash movements' },
  { key: 'cash:manage', description: 'Open and close cash registers' },
  { key: 'reports:read', description: 'View and export reports' },
  { key: 'audit:read', description: 'View audit logs' },
  { key: 'sync:manage', description: 'View and resolve synchronisation issues' },
];

export const SYSTEM_ROLES: ReadonlyArray<{ key: string; name: string; permissions: string[] | '*' }> = [
  { key: 'SUPER_ADMIN', name: 'Super Admin', permissions: '*' },
  { key: 'OWNER', name: 'Owner', permissions: '*' },
  {
    key: 'MANAGER',
    name: 'Manager',
    permissions: [
      'product:read', 'product:write', 'inventory:read', 'inventory:adjust', 'billing:create',
      'billing:cancel', 'billing:return', 'purchase:write', 'supplier:write', 'customer:write',
      'expense:write', 'cash:manage', 'reports:read', 'sync:manage',
    ],
  },
  {
    key: 'CASHIER',
    name: 'Cashier',
    permissions: ['product:read', 'inventory:read', 'billing:create', 'customer:write', 'cash:manage'],
  },
  {
    key: 'ACCOUNTANT',
    name: 'Accountant',
    permissions: ['reports:read', 'audit:read', 'expense:write', 'supplier:write', 'customer:write'],
  },
];
