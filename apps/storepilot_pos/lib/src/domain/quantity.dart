/// Quantities are stored as integer thousandths of a unit (1.250 kg = 1250).
/// The API uses decimal strings with three places ("1.250"); conversion happens here.
final RegExp _decimalQuantity = RegExp(r'^(-?)(\d{1,9})(?:\.(\d{1,3}))?$');

/// Display form without trailing zeros: 2000 -> "2", 1250 -> "1.25", -250 -> "-0.25".
String formatQuantity(int milli) {
  final sign = milli < 0 ? '-' : '';
  final abs = milli.abs();
  final whole = abs ~/ 1000;
  final fraction = (abs % 1000).toString().padLeft(3, '0').replaceFirst(RegExp(r'0+$'), '');
  return fraction.isEmpty ? '$sign$whole' : '$sign$whole.$fraction';
}

/// API form with exactly three decimals: 1250 -> "1.250", -2000 -> "-2.000".
String quantityToDecimal(int milli) {
  final sign = milli < 0 ? '-' : '';
  final abs = milli.abs();
  return '$sign${abs ~/ 1000}.${(abs % 1000).toString().padLeft(3, '0')}';
}

/// Parses user input such as "2", "1.5" or "-0.250". Returns null if invalid.
int? parseQuantityMilli(String input) {
  final match = _decimalQuantity.firstMatch(input.trim());
  if (match == null) return null;
  final whole = int.parse(match.group(2)!);
  final fraction = (match.group(3) ?? '').padRight(3, '0');
  final total = whole * 1000 + int.parse(fraction);
  return match.group(1) == '-' ? -total : total;
}
