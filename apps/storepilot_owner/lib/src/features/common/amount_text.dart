import 'package:storepilot_core/storepilot_core.dart';

/// Formats an API decimal string (e.g. "1250.00", "-5.00") for display with Indian grouping.
String formatAmount(String decimal) => Money.parse(decimal).display;
