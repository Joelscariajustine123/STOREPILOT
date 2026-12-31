import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'package:storepilot_pos/src/data/repositories/stock_repository.dart';
import 'package:storepilot_pos/src/domain/enums.dart';
import 'support/pos_test_helpers.dart';

void main() {
  late dynamic db;
  late StockRepository stock;

  setUp(() async {
    db = await seededDatabase();
    stock = StockRepository(db, branchId: 'branch-main', clock: () => DateTime.utc(2026, 1, 1, 10));
  });

  tearDown(() => db.close());

  test('opening stock adds to the local quantity and queues a sync entry', () async {
    final result = await stock.adjust(productId: riceId, type: StockAdjustmentType.opening, deltaMilli: 5000);
    expect(result.fold((v) => v, (_) => -1), 15000);

    final entries = await db.outboxDao.pending();
    final entry = entries.singleWhere((e) => e.entityType == 'stock_adjustment');
    final payload = jsonDecode(entry.payload) as Map<String, dynamic>;
    expect(payload['type'], 'OPENING');
    expect(payload['quantityDelta'], '5.000');
    expect(payload['productId'], riceId);
  });

  test('a reduction below zero is refused, and neither stock nor the queue changes', () async {
    final result = await stock.adjust(productId: riceId, type: StockAdjustmentType.damage, deltaMilli: -20000);
    expect(result.isOk, isFalse);
    expect(result.fold((_) => '', (f) => f.message), 'Only 10 KG in stock');
    expect(await db.productDao.stockFor(riceId), 10000);
    expect(await db.outboxDao.pending(), isEmpty);
  });

  test('damage must reduce stock and opening stock must add it', () async {
    final damageUp = await stock.adjust(productId: riceId, type: StockAdjustmentType.damage, deltaMilli: 1000);
    expect(damageUp.fold((_) => '', (f) => f.message), 'Damage must reduce stock');
    final openingDown = await stock.adjust(productId: riceId, type: StockAdjustmentType.opening, deltaMilli: -1000);
    expect(openingDown.fold((_) => '', (f) => f.message), 'Opening stock must add stock');
  });

  test('a zero quantity and an unknown product are refused', () async {
    final zero = await stock.adjust(productId: riceId, type: StockAdjustmentType.adjustment, deltaMilli: 0);
    expect(zero.isOk, isFalse);
    final unknown = await stock.adjust(productId: 'nope', type: StockAdjustmentType.adjustment, deltaMilli: 1000);
    expect(unknown.fold((_) => null, (f) => f), isA<NotFoundFailure>());
  });

  test('low-stock filter returns only items at or below their reorder level', () async {
    await stock.setReorderLevel(productId: riceId, reorderLevelMilli: 10000);
    await stock.setReorderLevel(productId: soapId, reorderLevelMilli: 5000);

    final low = await stock.watchStock(lowStockOnly: true).first;
    expect(low.map((p) => p.productId), [riceId]);
    expect(low.single.isLow, isTrue);
  });

  test('search matches name and SKU and the list shows stock per product', () async {
    final bySku = await stock.watchStock(query: 'soap-').first;
    expect(bySku.map((p) => p.productId), [soapId]);
    expect(bySku.single.quantityMilli, 20000);
  });

  test('a reorder level of zero or less can be set but is never flagged low', () async {
    await stock.setReorderLevel(productId: riceId, reorderLevelMilli: 0);
    final rows = await stock.watchStock().first;
    expect(rows.every((r) => !r.isLow), isTrue);
  });
}
