import 'package:drift/drift.dart';
import '../../../domain/enums.dart';
import '../pos_database.dart';
import '../tables.dart';

part 'outbox_dao.g.dart';

@DriftAccessor(tables: [OutboxEntries, SyncLogs])
class OutboxDao extends DatabaseAccessor<PosDatabase> with _$OutboxDaoMixin {
  OutboxDao(super.db);

  Future<void> enqueue(OutboxEntriesCompanion entry) => into(outboxEntries).insert(entry);

  Future<OutboxEntry?> findByKey(String idempotencyKey) =>
      (select(outboxEntries)..where((e) => e.idempotencyKey.equals(idempotencyKey))).getSingleOrNull();

  /// Failed entries that have not used up their attempts. They go back to pending on the next sync.
  Future<List<OutboxEntry>> retryableFailed({required int maxAttempts}) => (select(outboxEntries)
        ..where((e) => e.status.equalsValue(OutboxStatus.failed) & e.attempts.isSmallerThanValue(maxAttempts))
        ..orderBy([(e) => OrderingTerm.asc(e.createdAt)]))
      .get();

  Future<List<OutboxEntry>> pending({int limit = 50}) => (select(outboxEntries)
        ..where((e) => e.status.equalsValue(OutboxStatus.pending))
        ..orderBy([(e) => OrderingTerm.asc(e.createdAt)])
        ..limit(limit))
      .get();

  /// Moves an entry between states. The update only applies if the entry is still in
  /// [from], so two workers cannot both claim the same entry. Returns false if it was not.
  Future<bool> transition(
    String entryId, {
    required OutboxStatus from,
    required OutboxStatus to,
    required DateTime at,
    String? error,
  }) async {
    if (!from.canTransitionTo(to)) {
      throw StateError('Illegal outbox transition ${from.name} -> ${to.name}');
    }
    return transaction(() async {
      final current = await (select(outboxEntries)..where((e) => e.id.equals(entryId))).getSingleOrNull();
      if (current == null || current.status != from) return false;

      final changed = await (update(outboxEntries)..where((e) => e.id.equals(entryId) & e.status.equalsValue(from)))
          .write(OutboxEntriesCompanion(
        status: Value(to),
        updatedAt: Value(at),
        attempts: Value(to == OutboxStatus.processing ? current.attempts + 1 : current.attempts),
        lastError: Value(error),
        processedAt: to == OutboxStatus.synced ? Value(at) : const Value.absent(),
      ));
      if (changed == 0) return false;

      await into(syncLogs).insert(SyncLogsCompanion.insert(
        entryId: entryId,
        level: to == OutboxStatus.synced ? 'info' : (to == OutboxStatus.failed || to == OutboxStatus.requiresReview ? 'error' : 'info'),
        message: 'status ${from.name} -> ${to.name}${error == null ? '' : ': $error'}',
        createdAt: at,
      ));
      return true;
    });
  }

  /// Entries that still have to reach the server (pending, processing, failed, requires review).
  Stream<int> watchOpenCount() {
    final query = select(outboxEntries)..where((e) => e.status.equalsValue(OutboxStatus.synced).not());
    return query.watch().map((rows) => rows.length);
  }

  Future<List<SyncLog>> recentLogs({int limit = 50}) => (select(syncLogs)
        ..orderBy([(l) => OrderingTerm.desc(l.id)])
        ..limit(limit))
      .get();
}
