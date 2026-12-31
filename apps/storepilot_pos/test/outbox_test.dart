import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_pos/src/domain/enums.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';

void main() {
  test('state machine allows only the documented transitions', () {
    expect(OutboxStatus.pending.canTransitionTo(OutboxStatus.processing), isTrue);
    expect(OutboxStatus.processing.canTransitionTo(OutboxStatus.synced), isTrue);
    expect(OutboxStatus.processing.canTransitionTo(OutboxStatus.failed), isTrue);
    expect(OutboxStatus.processing.canTransitionTo(OutboxStatus.requiresReview), isTrue);
    expect(OutboxStatus.failed.canTransitionTo(OutboxStatus.pending), isTrue);
    expect(OutboxStatus.requiresReview.canTransitionTo(OutboxStatus.pending), isTrue);

    expect(OutboxStatus.pending.canTransitionTo(OutboxStatus.synced), isFalse);
    expect(OutboxStatus.synced.canTransitionTo(OutboxStatus.pending), isFalse);
    expect(OutboxStatus.synced.canTransitionTo(OutboxStatus.failed), isFalse);
    expect(OutboxStatus.failed.canTransitionTo(OutboxStatus.synced), isFalse);
  });

  late PosDatabase db;
  final at = DateTime.utc(2026, 1, 1);

  setUp(() async {
    db = PosDatabase.inMemory();
    await db.outboxDao.enqueue(OutboxEntriesCompanion.insert(
      id: 'entry-1',
      idempotencyKey: 'key-1',
      entityType: 'sale',
      entityId: 'key-1',
      payload: '{}',
      status: OutboxStatus.pending,
      createdAt: at,
      updatedAt: at,
    ));
  });

  tearDown(() => db.close());

  test('a successful sync moves pending to synced and records a log', () async {
    expect(await db.outboxDao.transition('entry-1', from: OutboxStatus.pending, to: OutboxStatus.processing, at: at), isTrue);
    expect(await db.outboxDao.transition('entry-1', from: OutboxStatus.processing, to: OutboxStatus.synced, at: at), isTrue);

    final entry = await db.outboxDao.findByKey('key-1');
    expect(entry?.status, OutboxStatus.synced);
    expect(entry?.attempts, 1);
    expect(entry?.processedAt?.toUtc(), at);
    expect((await db.outboxDao.recentLogs()).length, 2);
  });

  test('a claim with a stale "from" state is refused without changing the entry', () async {
    final claimed = await db.outboxDao.transition('entry-1', from: OutboxStatus.failed, to: OutboxStatus.pending, at: at);
    expect(claimed, isFalse);
    expect((await db.outboxDao.findByKey('key-1'))?.status, OutboxStatus.pending);
  });

  test('an illegal transition throws before touching the database', () async {
    expect(
      () => db.outboxDao.transition('entry-1', from: OutboxStatus.pending, to: OutboxStatus.synced, at: at),
      throwsA(isA<StateError>()),
    );
    expect((await db.outboxDao.findByKey('key-1'))?.status, OutboxStatus.pending);
  });

  test('open count excludes synced entries', () async {
    expect(await db.outboxDao.watchOpenCount().first, 1);
    await db.outboxDao.transition('entry-1', from: OutboxStatus.pending, to: OutboxStatus.processing, at: at);
    await db.outboxDao.transition('entry-1', from: OutboxStatus.processing, to: OutboxStatus.synced, at: at);
    expect(await db.outboxDao.watchOpenCount().first, 0);
  });

  test('idempotency key is unique', () async {
    expect(
      () => db.outboxDao.enqueue(OutboxEntriesCompanion.insert(
        id: 'entry-2',
        idempotencyKey: 'key-1',
        entityType: 'sale',
        entityId: 'key-1',
        payload: '{}',
        status: OutboxStatus.pending,
        createdAt: at,
        updatedAt: at,
      )),
      throwsA(anything),
    );
  });
}
