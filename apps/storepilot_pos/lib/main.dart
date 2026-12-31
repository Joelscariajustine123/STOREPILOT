import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'src/app/pos_app.dart';
import 'src/app/pos_providers.dart';
import 'src/data/local/pos_database.dart';

/// Entry point: StorePilot POS (Windows desktop).
void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(
    ProviderScope(
      overrides: [
        sessionStorageProvider.overrideWithValue(SecureSessionStorage()),
        posDatabaseProvider.overrideWithValue(PosDatabase.onDisk()),
      ],
      child: const PosApp(),
    ),
  );
}
