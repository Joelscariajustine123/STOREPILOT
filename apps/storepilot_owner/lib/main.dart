import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'src/app/owner_app.dart';

/// Entry point: StorePilot Owner (Android and iOS).
void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(
    ProviderScope(
      overrides: [
        sessionStorageProvider.overrideWithValue(SecureSessionStorage()),
      ],
      child: const OwnerApp(),
    ),
  );
}
