import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';

void main() {
  group('Money.parse', () {
    test('parses integers, one and two decimals', () {
      expect(Money.parse('1250').paise, 125000);
      expect(Money.parse('12.5').paise, 1250);
      expect(Money.parse('12.50').paise, 1250);
      expect(Money.parse('0.05').paise, 5);
    });

    test('parses negative amounts', () {
      expect(Money.parse('-3.10').paise, -310);
    });

    test('rejects more than two decimal places and non-numbers', () {
      expect(() => Money.parse('1.999'), throwsFormatException);
      expect(() => Money.parse('abc'), throwsFormatException);
      expect(() => Money.parse(''), throwsFormatException);
    });
  });

  group('Money formatting', () {
    test('toDecimalString matches the API format', () {
      expect(const Money.paise(1250).toDecimalString(), '12.50');
      expect(const Money.paise(5).toDecimalString(), '0.05');
      expect(const Money.paise(-310).toDecimalString(), '-3.10');
    });

    test('display uses Indian digit grouping', () {
      expect(const Money.paise(123456789).display, '₹12,34,567.89');
      expect(const Money.paise(99900).display, '₹999.00');
      expect(const Money.paise(100000).display, '₹1,000.00');
    });

    test('arithmetic stays exact', () {
      final total = Money.parse('0.10') + Money.parse('0.20');
      expect(total, Money.parse('0.30'));
      expect(total.paise, 30);
    });
  });
}
