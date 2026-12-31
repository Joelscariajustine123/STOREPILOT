import 'package:material_ui/material_ui.dart';
import 'storepilot_colors.dart';

/// Light and dark themes built from one seed colour, so both apps look the same.
ThemeData buildStorePilotTheme(Brightness brightness) {
  final scheme = ColorScheme.fromSeed(seedColor: StorePilotColors.brandTeal, brightness: brightness);
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    inputDecorationTheme: const InputDecorationTheme(
      border: OutlineInputBorder(),
      filled: true,
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(minimumSize: const Size(48, 48)),
    ),
  );
}
