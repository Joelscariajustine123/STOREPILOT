import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../data/sync/sync_service.dart';
import '../data/sync/sync_transport.dart';
import 'pos_providers.dart';

final Provider<SyncTransport> syncTransportProvider = Provider<SyncTransport>(
  (ref) => ApiSyncTransport(ref.watch(apiClientProvider)),
);

final Provider<SyncService> syncServiceProvider = Provider<SyncService>(
  (ref) => SyncService(
    db: ref.watch(posDatabaseProvider),
    transport: ref.watch(syncTransportProvider),
    deviceId: ref.watch(terminalConfigProvider).deviceId,
    branchId: ref.watch(terminalConfigProvider).branchId,
  ),
);
