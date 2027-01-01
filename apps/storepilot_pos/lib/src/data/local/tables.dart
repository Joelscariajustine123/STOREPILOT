import 'package:drift/drift.dart';
import '../../domain/enums.dart';

/// Local catalogue. Money is stored in paise and GST in basis points: no floating point.
class Products extends Table {
  TextColumn get id => text()();
  TextColumn get sku => text()();
  TextColumn get name => text()();
  TextColumn get categoryName => text().nullable()();
  TextColumn get brandName => text().nullable()();
  TextColumn get hsnCode => text().nullable()();
  IntColumn get gstRateBasisPoints => integer().withDefault(const Constant(0))();
  IntColumn get mrpPaise => integer()();
  IntColumn get sellingPricePaise => integer()();
  TextColumn get unit => text().withDefault(const Constant('PCS'))();
  BoolColumn get trackBatches => boolean().withDefault(const Constant(false))();
  BoolColumn get isActive => boolean().withDefault(const Constant(true))();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {id};

  @override
  List<Set<Column<Object>>> get uniqueKeys => [
        {sku},
      ];
}

class ProductBarcodes extends Table {
  TextColumn get code => text()();
  TextColumn get productId => text().references(Products, #id, onDelete: KeyAction.cascade)();

  @override
  Set<Column<Object>> get primaryKey => {code};
}

class StockLevels extends Table {
  TextColumn get productId => text().references(Products, #id, onDelete: KeyAction.cascade)();
  IntColumn get quantityMilli => integer().withDefault(const Constant(0))();
  IntColumn get reorderLevelMilli => integer().withDefault(const Constant(0))();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {productId};
}

class Customers extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get phone => text().nullable()();
  IntColumn get creditLimitPaise => integer().withDefault(const Constant(0))();
  IntColumn get outstandingPaise => integer().withDefault(const Constant(0))();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// A bill. `id` is the client UUID, so the same bill can never be stored twice.
class Sales extends Table {
  TextColumn get id => text()();
  TextColumn get billNumber => text()();
  TextColumn get branchId => text()();
  TextColumn get cashierId => text()();
  TextColumn get customerId => text().nullable()();
  TextColumn get deviceId => text().nullable()();
  TextColumn get status => textEnum<SaleStatus>()();
  IntColumn get subtotalPaise => integer()();
  IntColumn get discountPaise => integer()();
  IntColumn get taxPaise => integer()();
  IntColumn get roundOffPaise => integer()();
  IntColumn get grandTotalPaise => integer()();
  IntColumn get changePaise => integer()();
  DateTimeColumn get createdAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {id};

  @override
  List<Set<Column<Object>>> get uniqueKeys => [
        {branchId, billNumber},
      ];
}

class SaleItems extends Table {
  TextColumn get id => text()();
  TextColumn get saleId => text().references(Sales, #id, onDelete: KeyAction.cascade)();
  TextColumn get productId => text()();
  TextColumn get productName => text()();
  IntColumn get quantityMilli => integer()();
  IntColumn get unitPricePaise => integer()();
  IntColumn get discountPaise => integer()();
  IntColumn get gstRateBasisPoints => integer()();
  IntColumn get taxPaise => integer()();
  IntColumn get lineTotalPaise => integer()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

class SalePayments extends Table {
  TextColumn get id => text()();
  TextColumn get saleId => text().references(Sales, #id, onDelete: KeyAction.cascade)();
  TextColumn get method => textEnum<PaymentMethod>()();
  IntColumn get amountPaise => integer()();
  TextColumn get reference => text().nullable()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Transactions waiting to reach the server. Rows are kept after syncing (status = synced)
/// so the local history stays complete; they are never deleted before server confirmation.
class OutboxEntries extends Table {
  TextColumn get id => text()();
  TextColumn get idempotencyKey => text().unique()();
  TextColumn get entityType => text()();
  TextColumn get entityId => text()();
  TextColumn get payload => text()();
  TextColumn get status => textEnum<OutboxStatus>()();
  IntColumn get attempts => integer().withDefault(const Constant(0))();
  TextColumn get lastError => text().nullable()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get updatedAt => dateTime()();
  DateTimeColumn get processedAt => dateTime().nullable()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Key/value sync state, such as the pull cursor for products and customers.
class SyncStates extends Table {
  TextColumn get key => text()();
  TextColumn get value => text()();

  @override
  Set<Column<Object>> get primaryKey => {key};
}

class SyncLogs extends Table {
  IntColumn get id => integer().autoIncrement()();
  TextColumn get entryId => text()();
  TextColumn get level => text()(); // info | warning | error
  TextColumn get message => text()();
  DateTimeColumn get createdAt => dateTime()();
}

/// Next bill number per prefix (one prefix per billing series). Incremented inside the
/// sale transaction, so a failed sale never consumes a number and numbers stay gap-free.
class BillCounters extends Table {
  TextColumn get prefix => text()();
  IntColumn get lastNumber => integer().withDefault(const Constant(0))();

  @override
  Set<Column<Object>> get primaryKey => {prefix};
}
