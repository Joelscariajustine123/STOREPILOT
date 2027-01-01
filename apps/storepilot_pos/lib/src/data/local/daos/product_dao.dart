import 'package:drift/drift.dart';
import '../pos_database.dart';
import '../tables.dart';

part 'product_dao.g.dart';

@DriftAccessor(tables: [Products, ProductBarcodes, StockLevels])
class ProductDao extends DatabaseAccessor<PosDatabase> with _$ProductDaoMixin {
  ProductDao(super.db);

  /// Exact barcode lookup, the scanner path. Returns null when unknown.
  Future<Product?> findByBarcode(String code) async {
    final link = await (select(productBarcodes)..where((b) => b.code.equals(code))).getSingleOrNull();
    if (link == null) return null;
    return (select(products)..where((p) => p.id.equals(link.productId))).getSingleOrNull();
  }

  /// Name or SKU search, optionally limited to one category and/or brand.
  Future<List<Product>> search(String text, {int limit = 30, String? categoryName, String? brandName}) {
    final needle = '%${text.trim().toLowerCase()}%';
    return (select(products)
          ..where((p) =>
              (p.name.lower().like(needle) | p.sku.lower().like(needle)) &
              p.isActive.equals(true) &
              matchesFilter(p, categoryName: categoryName, brandName: brandName))
          ..orderBy([(p) => OrderingTerm.asc(p.name)])
          ..limit(limit))
        .get();
  }

  /// Category and brand filter as a SQL condition. A null filter matches every product.
  Expression<bool> matchesFilter(Products p, {String? categoryName, String? brandName}) {
    Expression<bool> condition = const Constant(true);
    if (categoryName != null) condition = condition & p.categoryName.equals(categoryName);
    if (brandName != null) condition = condition & p.brandName.equals(brandName);
    return condition;
  }

  /// Sorted, distinct non-empty values of one text column (category or brand names).
  Future<List<String>> distinctValues(GeneratedColumn<String> column) async {
    final query = selectOnly(products, distinct: true)
      ..addColumns([column])
      ..where(column.isNotNull())
      ..orderBy([OrderingTerm.asc(column)]);
    final rows = await query.map((row) => row.read(column)).get();
    return [for (final value in rows) if (value != null && value.isNotEmpty) value];
  }

  Future<void> upsertProducts(List<ProductsCompanion> rows) =>
      batch((b) => b.insertAllOnConflictUpdate(products, rows));

  /// Replaces the barcodes of a product. A barcode belongs to one product only.
  Future<void> replaceBarcodes(String productId, List<String> codes) async {
    await (delete(productBarcodes)..where((b) => b.productId.equals(productId))).go();
    await batch((b) => b.insertAll(
          productBarcodes,
          [for (final code in codes) ProductBarcodesCompanion.insert(code: code, productId: productId)],
          mode: InsertMode.insertOrReplace,
        ));
  }

  Future<void> setStock(String productId, int quantityMilli, DateTime at) =>
      into(stockLevels).insertOnConflictUpdate(
        StockLevelsCompanion.insert(productId: productId, quantityMilli: Value(quantityMilli), updatedAt: at),
      );

  /// Sets the reorder level without touching the quantity.
  Future<void> setReorderLevel(String productId, int reorderLevelMilli, DateTime at) =>
      into(stockLevels).insert(
        StockLevelsCompanion.insert(productId: productId, reorderLevelMilli: Value(reorderLevelMilli), updatedAt: at),
        onConflict: DoUpdate(
          (_) => StockLevelsCompanion(reorderLevelMilli: Value(reorderLevelMilli), updatedAt: Value(at)),
          target: [stockLevels.productId],
        ),
      );

  Future<int> stockFor(String productId) async {
    final row = await (select(stockLevels)..where((s) => s.productId.equals(productId))).getSingleOrNull();
    return row?.quantityMilli ?? 0;
  }

  Future<int> countProducts() async {
    final rows = await select(products).get();
    return rows.length;
  }
}
