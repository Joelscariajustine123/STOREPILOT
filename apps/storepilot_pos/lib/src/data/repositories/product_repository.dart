import 'package:drift/drift.dart';
import '../local/pos_database.dart';

/// A product as received from the server catalogue.
class CatalogueProduct {
  const CatalogueProduct({
    required this.id,
    required this.sku,
    required this.name,
    required this.gstRateBasisPoints,
    required this.mrpPaise,
    required this.sellingPricePaise,
    this.categoryName,
    this.brandName,
    this.hsnCode,
    this.unit = 'PCS',
    this.trackBatches = false,
    this.isActive = true,
    this.barcodes = const [],
    this.stockMilli = 0,
  });

  final String id;
  final String sku;
  final String name;
  final String? categoryName;
  final String? brandName;
  final String? hsnCode;
  final int gstRateBasisPoints;
  final int mrpPaise;
  final int sellingPricePaise;
  final String unit;
  final bool trackBatches;
  final bool isActive;
  final List<String> barcodes;
  final int stockMilli;
}

/// Local product catalogue used by the POS for search, barcode scanning and stock lookup.
class ProductRepository {
  ProductRepository(this._db, {DateTime Function() clock = DateTime.now}) : _clock = clock;

  final PosDatabase _db;
  final DateTime Function() _clock;

  Future<Product?> findByBarcode(String code) => _db.productDao.findByBarcode(code.trim());

  Future<List<Product>> search(String text, {int limit = 30, String? categoryName, String? brandName}) =>
      _db.productDao.search(text, limit: limit, categoryName: categoryName, brandName: brandName);

  /// Distinct category names on this till, for the filter menus.
  Future<List<String>> categoryNames() => _db.productDao.distinctValues(_db.products.categoryName);

  /// Distinct brand names on this till, for the filter menus.
  Future<List<String>> brandNames() => _db.productDao.distinctValues(_db.products.brandName);

  Future<int> stockFor(String productId) => _db.productDao.stockFor(productId);

  /// Inserts or updates catalogue products together with their barcodes and stock, atomically.
  Future<void> upsertCatalogue(List<CatalogueProduct> items) async {
    final now = _clock();
    await _db.transaction(() async {
      await _db.productDao.upsertProducts([
        for (final item in items)
          ProductsCompanion.insert(
            id: item.id,
            sku: item.sku,
            name: item.name,
            categoryName: Value(item.categoryName),
            brandName: Value(item.brandName),
            hsnCode: Value(item.hsnCode),
            gstRateBasisPoints: Value(item.gstRateBasisPoints),
            mrpPaise: item.mrpPaise,
            sellingPricePaise: item.sellingPricePaise,
            unit: Value(item.unit),
            trackBatches: Value(item.trackBatches),
            isActive: Value(item.isActive),
            updatedAt: now,
          ),
      ]);
      for (final item in items) {
        await _db.productDao.replaceBarcodes(item.id, item.barcodes);
        await _db.productDao.setStock(item.id, item.stockMilli, now);
      }
    });
  }
}
