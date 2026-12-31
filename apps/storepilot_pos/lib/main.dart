import 'package:material_ui/material_ui.dart';
import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'src/app/pos_app.dart';
import 'src/app/pos_providers.dart';
import 'src/app/sync_providers.dart';
import 'src/data/local/pos_database.dart';

/// How often the till tries to send queued bills and refresh the catalogue.
const Duration _syncInterval = Duration(seconds: 60);

/// Entry point: StorePilot POS (Windows desktop).
void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final container = ProviderContainer(
    overrides: [
      sessionStorageProvider.overrideWithValue(SecureSessionStorage()),
      posDatabaseProvider.overrideWithValue(PosDatabase.onDisk()),
    ],
  );
  // Background sync runs outside the widget tree, so screens and tests are not affected.
  Timer.periodic(_syncInterval, (_) => unawaited(container.read(syncServiceProvider).syncOnce()));
  runApp(UncontrolledProviderScope(container: container, child: const PosApp()));
}
