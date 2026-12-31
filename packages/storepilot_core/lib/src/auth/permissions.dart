/// Permission keys. Must match `backend/src/database/seed-catalog.ts`.
abstract final class Permissions {
  static const String productRead = 'product:read';
  static const String productWrite = 'product:write';
  static const String inventoryRead = 'inventory:read';
  static const String inventoryAdjust = 'inventory:adjust';
  static const String billingCreate = 'billing:create';
  static const String billingCancel = 'billing:cancel';
  static const String billingReturn = 'billing:return';
  static const String purchaseWrite = 'purchase:write';
  static const String supplierWrite = 'supplier:write';
  static const String customerWrite = 'customer:write';
  static const String expenseWrite = 'expense:write';
  static const String cashManage = 'cash:manage';
  static const String reportsRead = 'reports:read';
  static const String auditRead = 'audit:read';
  static const String userManage = 'user:manage';
  static const String syncManage = 'sync:manage';
}
