import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../data/local/pos_database.dart';
import '../data/repositories/product_repository.dart';
import '../data/repositories/sales_repository.dart';
import '../data/repositories/sync_queue_repository.dart';

/// Overridden in main() with the on-disk database, and in tests with an in-memory one.
final Provider<PosDatabase> posDatabaseProvider = Provider<PosDatabase>(
  (ref) => throw UnimplementedError('Override posDatabaseProvider in main()'),
);

/// Identity of this till. Set per terminal with --dart-define at build time.
class TerminalConfig {
  const TerminalConfig({required this.branchId, required this.billPrefix, required this.deviceId});

  final String branchId;

  /// Prefix for bill numbers, for example MAIN gives MAIN-000001.
  final String billPrefix;
  final String deviceId;
}

final Provider<TerminalConfig> terminalConfigProvider = Provider<TerminalConfig>(
  (ref) => const TerminalConfig(
    branchId: String.fromEnvironment('BRANCH_ID', defaultValue: 'branch-main'),
    billPrefix: String.fromEnvironment('BILL_PREFIX', defaultValue: 'MAIN'),
    deviceId: String.fromEnvironment('DEVICE_ID', defaultValue: 'pos-local'),
  ),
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
