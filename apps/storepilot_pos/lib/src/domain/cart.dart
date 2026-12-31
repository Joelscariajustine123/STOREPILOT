/// Shopping cart for one bill.
///
/// Selling prices are GST-inclusive (as printed on the MRP label), so GST is extracted
/// from each line total rather than added on top. All amounts are integers:
/// money in paise, quantities in thousandths, GST rates in basis points.
library;

/// Integer division rounding half up, for non-negative values.
int roundHalfUp(int numerator, int denominator) => (numerator + denominator ~/ 2) ~/ denominator;

/// Rounds a payable amount to the nearest rupee (half up), as used for round-off.
int roundToRupee(int paise) => roundHalfUp(paise, 100) * 100;

class CartLine {
  const CartLine({
    required this.productId,
    required this.productName,
    required this.unitPricePaise,
    required this.gstRateBasisPoints,
    required this.quantityMilli,
    this.discountPaise = 0,
  });

  final String productId;
  final String productName;
  final int unitPricePaise;
  final int gstRateBasisPoints;
  final int quantityMilli;
  final int discountPaise;

  /// Price before the line discount.
  int get grossPaise => roundHalfUp(unitPricePaise * quantityMilli, 1000);

  /// Amount the customer pays for this line, GST included.
  int get lineTotalPaise => (grossPaise - discountPaise).clamp(0, grossPaise);

  /// GST contained in [lineTotalPaise].
  int get taxPaise => roundHalfUp(lineTotalPaise * gstRateBasisPoints, 10000 + gstRateBasisPoints);

  CartLine copyWith({int? quantityMilli, int? discountPaise}) => CartLine(
        productId: productId,
        productName: productName,
        unitPricePaise: unitPricePaise,
        gstRateBasisPoints: gstRateBasisPoints,
        quantityMilli: quantityMilli ?? this.quantityMilli,
        discountPaise: discountPaise ?? this.discountPaise,
      );
}

class BillTotals {
  const BillTotals({
    required this.subtotalPaise,
    required this.discountPaise,
    required this.taxPaise,
    required this.roundOffPaise,
    required this.grandTotalPaise,
  });

  /// Sum of gross line amounts before discounts.
  final int subtotalPaise;
  final int discountPaise;

  /// GST included in the grand total.
  final int taxPaise;
  final int roundOffPaise;
  final int grandTotalPaise;

  static const BillTotals empty = BillTotals(
    subtotalPaise: 0,
    discountPaise: 0,
    taxPaise: 0,
    roundOffPaise: 0,
    grandTotalPaise: 0,
  );
}

/// Immutable cart. Every change returns a new cart, which keeps Riverpod state simple.
class Cart {
  const Cart([List<CartLine> lines = const []]) : _lines = lines;

  final List<CartLine> _lines;

  List<CartLine> get lines => List.unmodifiable(_lines);

  bool get isEmpty => _lines.isEmpty;

  /// Adds one product, or increases its quantity if it is already in the cart.
  Cart addProduct({
    required String productId,
    required String productName,
    required int unitPricePaise,
    required int gstRateBasisPoints,
    int quantityMilli = 1000,
  }) {
    final index = _lines.indexWhere((l) => l.productId == productId);
    if (index < 0) {
      return Cart([
        ..._lines,
        CartLine(
          productId: productId,
          productName: productName,
          unitPricePaise: unitPricePaise,
          gstRateBasisPoints: gstRateBasisPoints,
          quantityMilli: quantityMilli,
        ),
      ]);
    }
    final existing = _lines[index];
    return _map(productId, (_) => existing.copyWith(quantityMilli: existing.quantityMilli + quantityMilli));
  }

  /// Sets an exact quantity. Zero or less removes the line.
  Cart setQuantity(String productId, int quantityMilli) {
    if (quantityMilli <= 0) return remove(productId);
    return _map(productId, (l) => l.copyWith(quantityMilli: quantityMilli));
  }

  /// Sets an absolute line discount, limited to the gross line amount.
  Cart setDiscount(String productId, int discountPaise) =>
      _map(productId, (l) => l.copyWith(discountPaise: discountPaise.clamp(0, l.grossPaise)));

  Cart remove(String productId) => Cart(_lines.where((l) => l.productId != productId).toList());

  BillTotals get totals {
    if (_lines.isEmpty) return BillTotals.empty;
    final subtotal = _lines.fold<int>(0, (sum, l) => sum + l.grossPaise);
    final discount = _lines.fold<int>(0, (sum, l) => sum + l.discountPaise);
    final tax = _lines.fold<int>(0, (sum, l) => sum + l.taxPaise);
    final total = _lines.fold<int>(0, (sum, l) => sum + l.lineTotalPaise);
    final grand = roundToRupee(total);
    return BillTotals(
      subtotalPaise: subtotal,
      discountPaise: discount,
      taxPaise: tax,
      roundOffPaise: grand - total,
      grandTotalPaise: grand,
    );
  }

  Cart _map(String productId, CartLine Function(CartLine line) change) =>
      Cart([for (final l in _lines) if (l.productId == productId) change(l) else l]);
}
