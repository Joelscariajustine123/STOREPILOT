import 'dart:convert';
import 'package:drift/drift.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../domain/quantity.dart';
import '../../domain/enums.dart';
import '../local/pos_database.dart';
import 'sync_transport.dart';

/// Result of one sync run. Counts are for display; entries keep their own state in the outbox.
class SyncReport {
  const SyncReport({
    this.synced = 0,
    this.needsReview = 0,
    this.failed = 0,
    this.productsPulled = 0,
    this.customersPulled = 0,
    this.error,
  });
  final int synced;
  final int needsReview;
  final int failed;
  final int productsPulled;
  final int customersPulled;
  final String? error;
  bool get isOnline => error == null;
}

/// Moves the till's outbox to the server and keeps the local catalogue and customers up to date.
///
/// Each outbox entry goes pending -> processing -> (synced | requiresReview | failed). A failed
/// entry returns to pending on the next run, up to [maxAttempts] times. Requests are safe to repeat
/// because the server keys every change by its client UUID.
class SyncService {
  SyncService({
    required PosDatabase db,
    required SyncTransport transport,
    required String deviceId,
    DateTime Function() clock = DateTime.now,
    this.branchId,
    this.maxAttempts = 5,
    this.batchSize = 50,
  })  : _db = db,
        _transport = transport,
        _deviceId = deviceId,
        _clock = clock;

  /// This till's branch. Stock from the catalogue pull is stored only for this branch.
  final String? branchId;

  final PosDatabase _db;
  final SyncTransport _transport;
  final String _deviceId;
  final DateTime Function() _clock;
  final int maxAttempts;
  final int batchSize;
  bool _running = false;

  bool get isRunning => _running;

  /// Pushes pending changes, then pulls catalogue and customers. Returns null if a run is already in progress.
  Future<SyncReport?> syncOnce() async {
    if (_running) return null;
    _running = true;
    try {
      final push = await _push();
      if (push.error != null) return push;
      final products = await _pullAll('products', _transport.pullProducts, _applyProducts);
      final customers = await _pullAll('customers', _transport.pullCustomers, _applyCustomers);
      return SyncReport(
        synced: push.synced,
        needsReview: push.needsReview,
        failed: push.failed,
        productsPulled: products,
        customersPulled: customers,
        error: products < 0 || customers < 0 ? 'Could not refresh the catalogue' : null,
      );
    } finally {
      _running = false;
    }
  }

  // ---- push ------------------------------------------------------------------

  Future<SyncReport> _push() async {
    await _requeueFailed();
    final rows = await _db.outboxDao.pending(limit: batchSize);
    final claimed = <OutboxEntry>[];
    for (final row in rows) {
      final ok = await _db.outboxDao.transition(
        row.id,
        from: OutboxStatus.pending,
        to: OutboxStatus.processing,
        at: _clock(),
      );
      if (ok) claimed.add(row);
    }
    if (claimed.isEmpty) return const SyncReport();

    final entries = [for (final row in claimed) _toPushEntry(row)];
    final List<PushOutcome> outcomes;
    try {
      outcomes = await _transport.push(deviceId: _deviceId, entries: entries);
    } on SyncTransportException catch (e) {
      await _markAll(claimed, OutboxStatus.failed, 'Offline or server unreachable: ${e.message}');
      return SyncReport(failed: claimed.length, error: e.message);
    } catch (e) {
      await _markAll(claimed, OutboxStatus.failed, 'Sync interrupted: $e');
      return SyncReport(failed: claimed.length, error: '$e');
    }

    final byKey = {for (final o in outcomes) o.clientUuid: o};
    final rowByKey = {for (final e in entries) e.clientUuid: claimed[entries.indexOf(e)]};
    var synced = 0;
    var review = 0;
    var failed = 0;
    for (final entry in entries) {
      final row = rowByKey[entry.clientUuid]!;
      final outcome = byKey[entry.clientUuid];
      final now = _clock();
      switch (outcome?.status) {
        case 'SYNCED':
          synced++;
          await _transition(row.id, OutboxStatus.synced, now);
        case 'REQUIRES_REVIEW':
          review++;
          await _transition(row.id, OutboxStatus.requiresReview, now, error: outcome?.error);
        case 'FAILED':
          failed++;
          await _transition(row.id, OutboxStatus.failed, now, error: outcome?.error);
        default:
          failed++;
          await _transition(row.id, OutboxStatus.failed, now, error: outcome?.error ?? 'No answer from server; will retry');
      }
    }
    return SyncReport(synced: synced, needsReview: review, failed: failed);
  }

  /// The payload's clientUuid is the idempotency key; it matches the server's answer to this row.
  PushEntry _toPushEntry(OutboxEntry row) {
    final payload = (jsonDecode(row.payload) as Map<String, dynamic>).cast<String, Object?>();
    return PushEntry(clientUuid: payload['clientUuid'] as String, entityType: row.entityType, payload: payload);
  }

  Future<void> _requeueFailed() async {
    final failed = await _db.outboxDao.retryableFailed(maxAttempts: maxAttempts);
    for (final row in failed) {
      await _transition(row.id, OutboxStatus.pending, _clock());
    }
  }

  Future<void> _markAll(List<OutboxEntry> rows, OutboxStatus to, String error) async {
    final now = _clock();
    for (final row in rows) {
      await _transition(row.id, to, now, error: error);
    }
  }

  Future<void> _transition(String id, OutboxStatus to, DateTime at, {String? error}) async {
    final from = switch (to) {
      OutboxStatus.pending => OutboxStatus.failed,
      OutboxStatus.synced || OutboxStatus.failed || OutboxStatus.requiresReview => OutboxStatus.processing,
      OutboxStatus.processing => OutboxStatus.pending,
    };
    await _db.outboxDao.transition(id, from: from, to: to, at: at, error: error);
  }

  // ---- pull ------------------------------------------------------------------

  /// Pulls every page for [name] from the saved cursor. Returns the item count, or -1 if the network failed.
  Future<int> _pullAll(
    String name,
    Future<PullPage> Function(String? cursor) fetch,
    Future<void> Function(List<Map<String, dynamic>> items) apply,
  ) async {
    var count = 0;
    var cursor = await _cursor(name);
    try {
      while (true) {
        final page = await fetch(cursor);
        await apply(page.items);
        count += page.items.length;
        if (page.nextCursor != null) {
          cursor = page.nextCursor;
          await _saveCursor(name, cursor!);
        }
        if (!page.hasMore) break;
      }
      return count;
    } catch (_) {
      return -1;
    }
  }

  Future<String?> _cursor(String name) async {
    final row = await (_db.select(_db.syncStates)..where((s) => s.key.equals('cursor:$name'))).getSingleOrNull();
    return row?.value;
  }

  Future<void> _saveCursor(String name, String value) => _db.into(_db.syncStates).insertOnConflictUpdate(
        SyncStatesCompanion.insert(key: 'cursor:$name', value: value),
      );

  Future<void> _applyProducts(List<Map<String, dynamic>> items) async {
    if (items.isEmpty) return;
    final rows = [
      for (final p in items)
        ProductsCompanion.insert(
          id: p['id'] as String,
          sku: p['sku'] as String,
          name: p['name'] as String,
          categoryName: Value(p['categoryName'] as String?),
          brandName: Value(p['brandName'] as String?),
          hsnCode: Value(p['hsnCode'] as String?),
          gstRateBasisPoints: Value(Money.parse(p['gstRate'] as String).paise),
          mrpPaise: Money.parse(p['mrp'] as String).paise,
          sellingPricePaise: Money.parse(p['sellingPrice'] as String).paise,
          unit: Value(p['unit'] as String),
          trackBatches: Value(p['trackBatches'] as bool),
          isActive: Value(p['isActive'] as bool),
          updatedAt: DateTime.parse(p['updatedAt'] as String).toLocal(),
        ),
    ];
    await _db.productDao.upsertProducts(rows);
    final now = _clock();
    for (final p in items) {
      final id = p['id'] as String;
      await _db.productDao.replaceBarcodes(id, (p['barcodes'] as List<dynamic>).cast<String>());
      final branch = branchId == null ? null : _stockFor(p, branchId!);
      if (branch != null) {
        await _db.into(_db.stockLevels).insertOnConflictUpdate(StockLevelsCompanion.insert(
              productId: id,
              quantityMilli: Value(branch.quantityMilli),
              reorderLevelMilli: Value(branch.reorderLevelMilli),
              updatedAt: now,
            ));
      }
    }
  }

  /// Stock for [branch] in one pulled product, in milli-units, or null when the pull has no usable row.
  ({int quantityMilli, int reorderLevelMilli})? _stockFor(Map<String, dynamic> product, String branch) {
    for (final row in (product['stock'] as List<dynamic>? ?? const [])) {
      final map = row as Map<String, dynamic>;
      if (map['branchId'] != branch) continue;
      final quantity = parseQuantityMilli(map['quantity'] as String);
      final reorder = parseQuantityMilli(map['reorderLevel'] as String);
      if (quantity == null || reorder == null) return null;
      return (quantityMilli: quantity, reorderLevelMilli: reorder);
    }
    return null;
  }

  Future<void> _applyCustomers(List<Map<String, dynamic>> items) async {
    if (items.isEmpty) return;
    await _db.batch((b) => b.insertAllOnConflictUpdate(
          _db.customers,
          [
            for (final c in items)
              CustomersCompanion.insert(
                id: c['id'] as String,
                name: c['name'] as String,
                phone: Value(c['phone'] as String?),
                creditLimitPaise: Value(Money.parse(c['creditLimit'] as String).paise),
                outstandingPaise: Value(Money.parse(c['outstanding'] as String).paise),
                updatedAt: DateTime.parse(c['updatedAt'] as String).toLocal(),
              ),
          ],
        ));
  }
}
