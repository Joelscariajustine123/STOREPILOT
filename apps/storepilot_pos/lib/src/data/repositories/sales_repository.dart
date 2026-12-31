import 'dart:convert';
import 'package:drift/drift.dart';
import 'package:uuid/uuid.dart';
import '../../domain/enums.dart';
import '../../domain/sale_draft.dart';
import '../local/pos_database.dart';

class SaleSaveResult {
  const SaleSaveResult({required this.sale, required this.created});

  /// The stored bill. When [created] is false, this is the bill saved by an earlier call.
  final Sale sale;
  final bool created;
}

/// Stores bills locally, atomically, and queues them for synchronisation.
///
/// Idempotent: saving the same client UUID twice returns the first result and
/// creates nothing new. Stock is deducted locally once, in the same transaction.
class SalesRepository {
  SalesRepository(this._db, {DateTime Function() clock = DateTime.now, Uuid? uuid})
      : _clock = clock,
        _uuid = uuid ?? const Uuid();

  final PosDatabase _db;
  final DateTime Function() _clock;
  final Uuid _uuid;

  Future<SaleSaveResult> recordSale(SaleDraft draft) async {
    final problems = draft.validate();
    if (problems.isNotEmpty) throw InvalidSaleException(problems);

    return _db.transaction(() async {
      final existing = await _db.salesDao.findById(draft.clientUuid);
      if (existing != null) return SaleSaveResult(sale: existing, created: false);

      final now = _clock();
      await _db.into(_db.sales).insert(SalesCompanion.insert(
            id: draft.clientUuid,
            billNumber: draft.billNumber,
            branchId: draft.branchId,
            cashierId: draft.cashierId,
            customerId: Value(draft.customerId),
            deviceId: Value(draft.deviceId),
            status: SaleStatus.completed,
            subtotalPaise: draft.subtotalPaise,
            discountPaise: draft.discountPaise,
            taxPaise: draft.taxPaise,
            roundOffPaise: draft.roundOffPaise,
            grandTotalPaise: draft.grandTotalPaise,
            changePaise: draft.changePaise,
            createdAt: now,
          ));

      for (final line in draft.lines) {
        await _db.into(_db.saleItems).insert(SaleItemsCompanion.insert(
              id: _uuid.v4(),
              saleId: draft.clientUuid,
              productId: line.productId,
              productName: line.productName,
              quantityMilli: line.quantityMilli,
              unitPricePaise: line.unitPricePaise,
              discountPaise: line.discountPaise,
              gstRateBasisPoints: line.gstRateBasisPoints,
              taxPaise: line.taxPaise,
              lineTotalPaise: line.lineTotalPaise,
            ));
        await _deductStock(line.productId, line.quantityMilli, now);
      }

      for (final payment in draft.payments) {
        await _db.into(_db.salePayments).insert(SalePaymentsCompanion.insert(
              id: _uuid.v4(),
              saleId: draft.clientUuid,
              method: payment.method,
              amountPaise: payment.amountPaise,
              reference: Value(payment.reference),
            ));
      }

      await _db.outboxDao.enqueue(OutboxEntriesCompanion.insert(
            id: _uuid.v4(),
            idempotencyKey: draft.clientUuid,
            entityType: 'sale',
            entityId: draft.clientUuid,
            payload: jsonEncode(draft.toSyncPayload(now)),
            status: OutboxStatus.pending,
            createdAt: now,
            updatedAt: now,
          ));

      final sale = await _db.salesDao.findById(draft.clientUuid);
      return SaleSaveResult(sale: sale!, created: true);
    });
  }

  /// Allocates the next bill number and records the sale in one transaction.
  ///
  /// If [clientUuid] was already saved, returns that bill and consumes no number.
  /// If validation fails, the number is rolled back and nothing is written.
  Future<SaleSaveResult> checkout({
    required String prefix,
    required String clientUuid,
    required SaleDraft Function(String billNumber) build,
  }) {
    return _db.transaction(() async {
      final existing = await _db.salesDao.findById(clientUuid);
      if (existing != null) return SaleSaveResult(sale: existing, created: false);
      final billNumber = await _nextBillNumber(prefix);
      return recordSale(build(billNumber));
    });
  }

  Future<String> _nextBillNumber(String prefix) async {
    final row = await (_db.select(_db.billCounters)..where((c) => c.prefix.equals(prefix))).getSingleOrNull();
    final next = (row?.lastNumber ?? 0) + 1;
    await _db.into(_db.billCounters).insertOnConflictUpdate(
          BillCountersCompanion.insert(prefix: prefix, lastNumber: Value(next)),
        );
    return '$prefix-${next.toString().padLeft(6, '0')}';
  }

  Future<void> _deductStock(String productId, int quantityMilli, DateTime at) async {
    final current = await _db.productDao.stockFor(productId);
    await _db.productDao.setStock(productId, current - quantityMilli, at);
  }

  Stream<List<Sale>> watchRecent({int limit = 20}) => _db.salesDao.watchRecent(limit: limit);
}
