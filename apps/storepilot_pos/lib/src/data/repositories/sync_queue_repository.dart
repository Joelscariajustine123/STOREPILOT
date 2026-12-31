import '../local/pos_database.dart';

/// Read access to the outbox for dashboards. Synchronisation itself is added in Phase 10.
class SyncQueueRepository {
  SyncQueueRepository(this._db);
  final PosDatabase _db;

  /// Number of transactions not yet confirmed by the server.
  Stream<int> watchOpenCount() => _db.outboxDao.watchOpenCount();
}
