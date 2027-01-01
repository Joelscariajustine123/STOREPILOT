import 'dart:convert';
import 'package:drift/drift.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'package:uuid/uuid.dart';
import '../../domain/enums.dart';
import '../../domain/quantity.dart';
import '../local/pos_database.dart';

/// A product with its local stock level, for the stock screen.
class ProductStock {
  const ProductStock({
    required this.productId,
    required this.sku,
    required this.name,
    required this.unit,
    required this.quantityMilli,
    required this.reorderLevelMilli,
    this.categoryName,
    this.brandName,
  });

  final String productId;
  final String sku;
  final String name;
  final String unit;
  final int quantityMilli;
  final int reorderLevelMilli;
  final String? categoryName;
  final String? brandName;

  bool get isLow => reorderLevelMilli > 0 && quantityMilli <= reorderLevelMilli;
}

/// Local stock on hand and manual adjustments. Every adjustment is queued for the server
/// in the same transaction, so it is never lost if the till goes offline.
class StockRepository {
  StockRepository(this._db, {required String branchId, DateTime Function() clock = DateTime.now, Uuid? uuid})
      : _branchId = branchId,
        _clock = clock,
        _uuid = uuid ?? const Uuid();

  final PosDatabase _db;
  final String _branchId;
  final DateTime Function() _clock;
  final Uuid _uuid;

  /// Active products with their stock, filtered by name or SKU, category, brand, and optionally low stock.
  Stream<List<ProductStock>> watchStock({
    String query = '',
    bool lowStockOnly = false,
    String? categoryName,
    String? brandName,
  }) {
    final products = _db.products;
    final levels = _db.stockLevels;
    final needle = '%${query.trim().toLowerCase()}%';

    final select = _db.select(products).join([
      leftOuterJoin(levels, levels.productId.equalsExp(products.id)),
    ]);
    select.where(products.isActive.equals(true) &
        (products.name.lower().like(needle) | products.sku.lower().like(needle)) &
        _db.productDao.matchesFilter(products, categoryName: categoryName, brandName: brandName));
    if (lowStockOnly) {
      select.where(levels.reorderLevelMilli.isBiggerThanValue(0) &
          levels.quantityMilli.isSmallerOrEqual(levels.reorderLevelMilli));
    }
    select.orderBy([OrderingTerm.asc(products.name)]);

    return select.watch().map((rows) => [
          for (final row in rows)
            ProductStock(
              productId: row.read(products.id)!,
              sku: row.read(products.sku)!,
              name: row.read(products.name)!,
              unit: row.read(products.unit)!,
              quantityMilli: row.read(levels.quantityMilli) ?? 0,
              reorderLevelMilli: row.read(levels.reorderLevelMilli) ?? 0,
              categoryName: row.read(products.categoryName),
              brandName: row.read(products.brandName),
            ),
        ]);
  }

  /// Applies a manual stock change. Returns the new quantity in thousandths.
  Future<Result<int>> adjust({
    required String productId,
    required StockAdjustmentType type,
    required int deltaMilli,
    String? note,
  }) async {
    if (deltaMilli == 0) return const Err(ValidationFailure('Enter a quantity other than zero'));
    if (type == StockAdjustmentType.damage && deltaMilli > 0) {
      return const Err(ValidationFailure('Damage must reduce stock'));
    }
    if (type == StockAdjustmentType.opening && deltaMilli < 0) {
      return const Err(ValidationFailure('Opening stock must add stock'));
    }

    final product = await (_db.select(_db.products)..where((p) => p.id.equals(productId))).getSingleOrNull();
    if (product == null) return const Err(NotFoundFailure(message: 'Product not found'));

    try {
      final next = await _db.transaction(() async {
        final now = _clock();
        final current = await _db.productDao.stockFor(productId);
        final updated = current + deltaMilli;
        if (updated < 0) throw _Shortfall(current);

        await _db.productDao.setStock(productId, updated, now);
        final key = _uuid.v4();
        await _db.outboxDao.enqueue(OutboxEntriesCompanion.insert(
          id: _uuid.v4(),
          idempotencyKey: key,
          entityType: 'stock_adjustment',
          entityId: productId,
          payload: jsonEncode({
            'clientUuid': key,
            'productId': productId,
            'branchId': _branchId,
            'type': type.apiValue,
            'quantityDelta': quantityToDecimal(deltaMilli),
            'note': note,
            'createdAt': now.toUtc().toIso8601String(),
          }),
          status: OutboxStatus.pending,
          createdAt: now,
          updatedAt: now,
        ));
        return updated;
      });
      return Ok(next);
    } on _Shortfall catch (shortfall) {
      return Err(ValidationFailure('Only ${formatQuantity(shortfall.available)} ${product.unit} in stock'));
    }
  }

  /// Sets the reorder level used for low-stock alerts. Local only; syncs with Phase 10.
  Future<Result<void>> setReorderLevel({required String productId, required int reorderLevelMilli}) async {
    if (reorderLevelMilli < 0) return const Err(ValidationFailure('Reorder level cannot be negative'));
    await _db.productDao.setReorderLevel(productId, reorderLevelMilli, _clock());
    return const Ok(null);
  }
}

class _Shortfall implements Exception {
  const _Shortfall(this.available);
  final int available;
}
