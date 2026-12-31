import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';
import 'package:storepilot_pos/src/data/repositories/stock_repository.dart';
import 'package:storepilot_pos/src/data/sync/sync_service.dart';
import 'package:storepilot_pos/src/data/sync/sync_transport.dart';
import 'package:storepilot_pos/src/domain/enums.dart';
import 'support/pos_test_helpers.dart';

/// Scripted transport: answers each push with the outcome the test sets, or throws.
class FakeTransport implements SyncTransport {
  Object? pushError;
  String Function(String clientUuid)? answer;
  final List<List<PushEntry>> pushes = [];
  final List<String?> productCursors = [];
  List<PullPage> productPages = [];
  List<PullPage> customerPages = [];
  Completer<void>? gate;

  @override
  Future<List<PushOutcome>> push({required String deviceId, required List<PushEntry> entries}) async {
    pushes.add(entries);
    if (gate != null) await gate!.future;
    if (pushError != null) throw pushError!;
    return [
      for (final e in entries) PushOutcome(clientUuid: e.clientUuid, status: answer?.call(e.clientUuid) ?? 'SYNCED', error: null),
    ];
  }

  @override
  Future<PullPage> pullProducts(String? cursor) async {
    productCursors.add(cursor);
    return productPages.removeAt(0);
  }

  @override
  Future<PullPage> pullCustomers(String? cursor) async =>
      customerPages.isEmpty ? const PullPage(items: [], nextCursor: null, hasMore: false) : customerPages.removeAt(0);
}

Future<void> queueOpening(PosDatabase db, {int milli = 5000}) async {
  await StockRepository(db, branchId: branchId, clock: () => DateTime.utc(2026, 1, 1, 10))
      .adjust(productId: riceId, type: StockAdjustmentType.opening, deltaMilli: milli);
}

Future<List<OutboxEntry>> outbox(PosDatabase db) => db.select(db.outboxEntries).get();

SyncService _service(PosDatabase db, FakeTransport transport, {int maxAttempts = 5}) => SyncService(
      db: db,
      transport: transport,
      deviceId: 'till-1',
      clock: () => DateTime.utc(2026, 1, 1, 10),
      maxAttempts: maxAttempts,
    );

void main() {
  late PosDatabase db;
  late FakeTransport transport;

  setUp(() async {
    db = await seededDatabase();
    transport = FakeTransport()..productPages = [const PullPage(items: [], nextCursor: null, hasMore: false)];
  });

  tearDown(() => db.close());

  test('a synced entry is marked synced and sent with its client UUID as the idempotency key', () async {
    await queueOpening(db);
    final report = await _service(db, transport).syncOnce();

    expect(report!.synced, 1);
    expect(transport.pushes.single.single.entityType, 'stock_adjustment');
    expect(transport.pushes.single.single.payload['branchId'], branchId);
    final row = (await outbox(db)).single;
    expect(row.status, OutboxStatus.synced);
    expect(transport.pushes.single.single.clientUuid, row.idempotencyKey);
  });

  test('an entry the server sends to review is marked requiresReview with the reason', () async {
    await queueOpening(db);
    transport.answer = (_) => 'REQUIRES_REVIEW';
    final report = await _service(db, transport).syncOnce();

    expect(report!.needsReview, 1);
    final row = (await outbox(db)).single;
    expect(row.status, OutboxStatus.requiresReview);
  });

  test('when the server cannot be reached, entries go to failed and are sent again on the next run', () async {
    await queueOpening(db);
    transport.pushError = const SyncTransportException('Network unreachable');
    final offline = await _service(db, transport).syncOnce();
    expect(offline!.error, 'Network unreachable');
    expect((await outbox(db)).single.status, OutboxStatus.failed);

    transport.pushError = null;
    final online = await _service(db, transport).syncOnce();
    expect(online!.synced, 1);
    final row = (await outbox(db)).single;
    expect(row.status, OutboxStatus.synced);
    expect(row.attempts, 2);
  });

  test('an entry that fails repeatedly stops being retried after the attempt limit', () async {
    await queueOpening(db);
    transport.pushError = const SyncTransportException('Server error');
    final service = _service(db, transport, maxAttempts: 2);
    await service.syncOnce();
    await service.syncOnce();
    await service.syncOnce();

    // Attempts 1 and 2 were sent; the third run leaves it failed and sends nothing.
    expect(transport.pushes.length, 2);
    expect((await outbox(db)).single.status, OutboxStatus.failed);
  });

  test('a second run while one is in progress does nothing', () async {
    await queueOpening(db);
    transport.gate = Completer<void>();
    final service = _service(db, transport);
    final first = service.syncOnce();
    expect(service.isRunning, isTrue);
    expect(await service.syncOnce(), isNull);
    transport.gate!.complete();
    await first;
    expect(service.isRunning, isFalse);
  });

  test('pulls products page by page, keeps barcodes, and saves the cursor for next time', () async {
    transport.productPages = [
      PullPage(
        items: [
          {
            'id': 'p-new', 'sku': 'NEW-1', 'name': 'Dal 1kg', 'categoryName': 'Grocery', 'hsnCode': '1104',
            'gstRate': '5.00', 'mrp': '180.00', 'sellingPrice': '165.00', 'unit': 'KG', 'trackBatches': false,
            'isActive': true, 'barcodes': ['DAL-1'], 'updatedAt': '2026-02-01T10:00:00.000Z',
          },
        ],
        nextCursor: '2026-02-01T10:00:00.000Z|p-new',
        hasMore: true,
      ),
      PullPage(items: [], nextCursor: '2026-02-02T10:00:00.000Z|p-x', hasMore: false),
    ];
    final report = await _service(db, transport).syncOnce();
    expect(report!.productsPulled, 1);

    final product = await (db.select(db.products)..where((p) => p.id.equals('p-new'))).getSingle();
    expect(product.sellingPricePaise, 16500);
    expect(product.gstRateBasisPoints, 500);
    expect(product.categoryName, 'Grocery');
    final barcode = await (db.select(db.productBarcodes)..where((b) => b.code.equals('DAL-1'))).getSingleOrNull();
    expect(barcode?.productId, 'p-new');

    final saved = await (db.select(db.syncStates)..where((s) => s.key.equals('cursor:products'))).getSingle();
    expect(saved.value, '2026-02-02T10:00:00.000Z|p-x');
  });

  test('the next pull starts from the saved cursor', () async {
    await db.into(db.syncStates).insert(SyncStatesCompanion.insert(key: 'cursor:products', value: '2026-02-02T10:00:00.000Z|p-x'));
    await _service(db, transport).syncOnce();
    expect(transport.productCursors.single, '2026-02-02T10:00:00.000Z|p-x');
  });

  test('pulls customers with their limit and outstanding balance', () async {
    transport.customerPages = [
      const PullPage(
        items: [
          {'id': 'c1', 'name': 'Asha', 'phone': '9800000001', 'creditLimit': '5000.00', 'outstanding': '1250.50', 'isActive': true, 'updatedAt': '2026-02-01T10:00:00.000Z'},
        ],
        nextCursor: '2026-02-01T10:00:00.000Z|c1',
        hasMore: false,
      ),
    ];
    final report = await _service(db, transport).syncOnce();
    expect(report!.customersPulled, 1);
    final customer = await (db.select(db.customers)..where((c) => c.id.equals('c1'))).getSingle();
    expect(customer.creditLimitPaise, 500000);
    expect(customer.outstandingPaise, 125050);
  });
}
