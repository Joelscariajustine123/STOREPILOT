import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_pos/src/domain/cart.dart';

Cart _soap({int qty = 1000, int unit = 4000}) => const Cart().addProduct(
      productId: 'soap',
      productName: 'Neem Soap',
      unitPricePaise: unit,
      gstRateBasisPoints: 1800,
      quantityMilli: qty,
    );

void main() {
  group('GST is extracted from GST-inclusive prices', () {
    test('two soaps at 40.00 incl. 18% GST: total 80.00, GST 12.20', () {
      final totals = _soap(qty: 2000).totals;
      expect(totals.grandTotalPaise, 8000);
      expect(totals.taxPaise, 1220);
      expect(totals.roundOffPaise, 0);
    });

    test('zero-rated product carries no GST', () {
      final cart = const Cart().addProduct(
        productId: 'milk',
        productName: 'Milk',
        unitPricePaise: 5000,
        gstRateBasisPoints: 0,
      );
      expect(cart.totals.taxPaise, 0);
    });
  });

  group('rounding', () {
    test('round-off rounds down below 50 paise', () {
      final totals = _soap(unit: 1040).totals; // 10.40
      expect(totals.grandTotalPaise, 1000);
      expect(totals.roundOffPaise, -40);
    });

    test('round-off rounds up at 50 paise', () {
      final totals = _soap(unit: 1050).totals;
      expect(totals.grandTotalPaise, 1100);
      expect(totals.roundOffPaise, 50);
    });

    test('grand total always equals total plus round-off', () {
      final totals = _soap(unit: 1337, qty: 3500).totals;
      expect(totals.grandTotalPaise, totals.subtotalPaise - totals.discountPaise + totals.roundOffPaise);
      expect(totals.grandTotalPaise % 100, 0);
    });
  });

  group('quantities and discounts', () {
    test('a fractional weight is priced to the paisa: 1.250 kg at 100.00/kg is 125.00', () {
      final cart = const Cart().addProduct(
        productId: 'rice',
        productName: 'Rice',
        unitPricePaise: 10000,
        gstRateBasisPoints: 500,
        quantityMilli: 1250,
      );
      expect(cart.totals.grandTotalPaise, 12500);
    });

    test('line discount reduces the total and is reported separately', () {
      final cart = _soap(qty: 2000).setDiscount('soap', 500);
      final totals = cart.totals;
      expect(totals.subtotalPaise, 8000);
      expect(totals.discountPaise, 500);
      expect(totals.grandTotalPaise, 7500);
    });

    test('a discount larger than the line is capped at the line value', () {
      final cart = _soap().setDiscount('soap', 99999);
      expect(cart.totals.grandTotalPaise, 0);
      expect(cart.totals.discountPaise, 4000);
    });

    test('scanning the same product twice increases its quantity', () {
      final cart = _soap().addProduct(
        productId: 'soap',
        productName: 'Neem Soap',
        unitPricePaise: 4000,
        gstRateBasisPoints: 1800,
      );
      expect(cart.lines.single.quantityMilli, 2000);
    });

    test('setting quantity to zero removes the line', () {
      expect(_soap().setQuantity('soap', 0).isEmpty, isTrue);
    });

    test('removing a line leaves other lines untouched', () {
      final cart = _soap().addProduct(
        productId: 'rice',
        productName: 'Rice',
        unitPricePaise: 5500,
        gstRateBasisPoints: 500,
      );
      final after = cart.remove('soap');
      expect(after.lines.map((l) => l.productId), ['rice']);
    });

    test('an empty cart has zero totals', () {
      expect(const Cart().totals.grandTotalPaise, 0);
    });

    test('carts are immutable: changing one does not change the original', () {
      final original = _soap();
      original.setQuantity('soap', 5000);
      expect(original.lines.single.quantityMilli, 1000);
    });
  });
}
