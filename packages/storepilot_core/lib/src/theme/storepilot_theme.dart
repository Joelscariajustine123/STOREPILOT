import 'package:material_ui/material_ui.dart';
import 'storepilot_colors.dart';

/// Light and dark themes built from one seed colour, so all apps look the same.
/// Rounded fields and buttons, flat app bars, and floating snack bars throughout.
ThemeData buildStorePilotTheme(Brightness brightness) {
  final scheme = ColorScheme.fromSeed(seedColor: StorePilotColors.brandTeal, brightness: brightness);
  final radius = BorderRadius.circular(12);
  final buttonShape = RoundedRectangleBorder(borderRadius: radius);
  const buttonMinimum = Size(48, 48);

  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: scheme.surface,
    appBarTheme: AppBarTheme(
      centerTitle: false,
      elevation: 0,
      scrolledUnderElevation: 1,
      backgroundColor: scheme.surface,
      foregroundColor: scheme.onSurface,
      titleTextStyle: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: scheme.onSurface),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      border: OutlineInputBorder(borderRadius: radius),
      enabledBorder: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: scheme.outlineVariant)),
      focusedBorder: OutlineInputBorder(
        borderRadius: radius,
        borderSide: BorderSide(color: scheme.primary, width: 2),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(minimumSize: buttonMinimum, shape: buttonShape, textStyle: const TextStyle(fontWeight: FontWeight.w600)),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(minimumSize: buttonMinimum, shape: buttonShape),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(minimumSize: buttonMinimum, shape: buttonShape),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: radius),
    ),
  );
}
