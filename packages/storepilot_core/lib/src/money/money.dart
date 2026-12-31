/// Money as an integer number of paise (1/100 rupee). Never use floating point for money.
final class Money implements Comparable<Money> {
  const Money.paise(this.paise);

  /// Zero.
  static const Money zero = Money.paise(0);

  /// Parses a decimal string such as "1250", "12.5" or "12.50" (as sent by the API).
  /// Throws [FormatException] for anything with more than two decimal places.
  factory Money.parse(String value) {
    final match = RegExp(r'^(-?)(\d+)(?:\.(\d{1,2}))?$').firstMatch(value.trim());
    if (match == null) throw FormatException('Invalid amount "$value"');
    final whole = int.parse(match.group(2)!);
    final fraction = (match.group(3) ?? '').padRight(2, '0');
    final total = whole * 100 + int.parse(fraction);
    return Money.paise(match.group(1) == '-' ? -total : total);
  }

  final int paise;

  Money operator +(Money other) => Money.paise(paise + other.paise);
  Money operator -(Money other) => Money.paise(paise - other.paise);
  Money operator *(num factor) => Money.paise((paise * factor).round());

  bool get isNegative => paise < 0;

  /// Decimal string with two places, e.g. "1250.00" (matches the API format).
  String toDecimalString() {
    final sign = paise < 0 ? '-' : '';
    final abs = paise.abs();
    return '$sign${abs ~/ 100}.${(abs % 100).toString().padLeft(2, '0')}';
  }

  /// Display string with Indian digit grouping, e.g. "₹12,34,567.50".
  String get display {
    final decimal = toDecimalString();
    final negative = decimal.startsWith('-');
    final body = negative ? decimal.substring(1) : decimal;
    final parts = body.split('.');
    final digits = parts[0];
    final grouped = _groupIndian(digits);
    return '${negative ? '-' : ''}₹$grouped.${parts[1]}';
  }

  static String _groupIndian(String digits) {
    if (digits.length <= 3) return digits;
    final last3 = digits.substring(digits.length - 3);
    var rest = digits.substring(0, digits.length - 3);
    final groups = <String>[];
    while (rest.length > 2) {
      groups.insert(0, rest.substring(rest.length - 2));
      rest = rest.substring(0, rest.length - 2);
    }
    if (rest.isNotEmpty) groups.insert(0, rest);
    return '${groups.join(',')},$last3';
  }

  @override
  int compareTo(Money other) => paise.compareTo(other.paise);

  @override
  bool operator ==(Object other) => other is Money && other.paise == paise;

  @override
  int get hashCode => paise.hashCode;

  @override
  String toString() => display;
}
