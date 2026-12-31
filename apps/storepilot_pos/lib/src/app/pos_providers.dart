import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../data/local/pos_database.dart';
import '../data/repositories/product_repository.dart';
import '../data/repositories/sales_repository.dart';
import '../data/repositories/sync_queue_repository.dart';

/// Overridden in main() with the on-disk database, and in tests with an in-memory one.
final Provider<PosDatabase> posDatabaseProvider = Provider<PosDatabase>(
  (ref) => throw UnimplementedError('Override posDatabaseProvider in main()'),
);

final Provider<ProductRepository> productRepositoryProvider =
    Provider<ProductRepository>((ref) => ProductRepository(ref.watch(posDatabaseProvider)));

final Provider<SalesRepository> salesRepositoryProvider =
    Provider<SalesRepository>((ref) => SalesRepository(ref.watch(posDatabaseProvider)));

final Provider<SyncQueueRepository> syncQueueRepositoryProvider =
    Provider<SyncQueueRepository>((ref) => SyncQueueRepository(ref.watch(posDatabaseProvider)));

final StreamProvider<int> openSyncCountProvider = StreamProvider<int>(
  (ref) => ref.watch(syncQueueRepositoryProvider).watchOpenCount(),
);
