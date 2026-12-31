import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_pos/src/domain/quantity.dart';

void main() {
  test('display drops trailing zeros and keeps the sign', () {
    expect(formatQuantity(2000), '2');
    expect(formatQuantity(1250), '1.25');
    expect(formatQuantity(-250), '-0.25');
    expect(formatQuantity(0), '0');
  });

  test('API form always has three decimals', () {
    expect(quantityToDecimal(1250), '1.250');
    expect(quantityToDecimal(-2000), '-2.000');
  });

  test('parsing accepts up to three decimals and rejects the rest', () {
    expect(parseQuantityMilli('2'), 2000);
    expect(parseQuantityMilli('1.5'), 1500);
    expect(parseQuantityMilli('-0.250'), -250);
    expect(parseQuantityMilli('1.2345'), isNull);
    expect(parseQuantityMilli('abc'), isNull);
    expect(parseQuantityMilli(''), isNull);
  });
}
