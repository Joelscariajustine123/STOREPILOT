import 'package:uuid/uuid.dart';
import 'enums.dart';

final RegExp _uuidV4 = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');

/// Thrown when a sale cannot be recorded because its data is inconsistent.
class InvalidSaleException implements Exception {
  const InvalidSaleException(this.problems);
  final List<String> problems;

  @override
  String toString() => 'InvalidSaleException: ${problems.join('; ')}';
}

class SaleLineDraft {
  const SaleLineDraft({
    required this.productId,
    required this.productName,
    required this.quantityMilli,
    required this.unitPricePaise,
    required this.discountPaise,
    required this.gstRateBasisPoints,
    required this.taxPaise,
    required this.lineTotalPaise,
  });

  final String productId;
  final String productName;

  /// Quantity in thousandths of a unit (1.250 kg = 1250).
  final int quantityMilli;
  final int unitPricePaise;
  final int discountPaise;

  /// GST in basis points (18% = 1800).
  final int gstRateBasisPoints;
  final int taxPaise;
  final int lineTotalPaise;
}

class PaymentDraft {
  const PaymentDraft({required this.method, required this.amountPaise, this.reference});
  final PaymentMethod method;
  final int amountPaise;
  final String? reference;
}

/// A bill ready to be stored. Totals are calculated by the billing use case (Phase 5);
/// this type only guarantees the record is internally consistent before it is saved.
class SaleDraft {
  const SaleDraft({
    required this.clientUuid,
    required this.billNumber,
    required this.cashierId,
    required this.branchId,
    required this.lines,
    required this.payments,
    required this.subtotalPaise,
    required this.discountPaise,
    required this.taxPaise,
    required this.roundOffPaise,
    required this.grandTotalPaise,
    this.customerId,
    this.deviceId,
  });

  /// Client-generated UUID v4. It is the idempotency key for the whole transaction.
  final String clientUuid;
  final String billNumber;
  final String cashierId;
  final String branchId;
  final String? customerId;
  final String? deviceId;
  final List<SaleLineDraft> lines;
  final List<PaymentDraft> payments;
  final int subtotalPaise;
  final int discountPaise;
  final int taxPaise;
  final int roundOffPaise;
  final int grandTotalPaise;

  int get tenderedPaise => payments.fold(0, (sum, p) => sum + p.amountPaise);

  /// Change due to the customer. Zero when payments equal the total.
  int get changePaise => tenderedPaise - grandTotalPaise;

  List<String> validate() {
    final problems = <String>[];
    if (!_uuidV4.hasMatch(clientUuid)) problems.add('clientUuid must be a UUID v4');
    if (!Uuid.isValidUUID(fromString: clientUuid)) problems.add('clientUuid is not a valid UUID');
    if (billNumber.trim().isEmpty) problems.add('billNumber is required');
    if (lines.isEmpty) problems.add('a sale needs at least one line');
    for (final line in lines) {
      if (line.quantityMilli <= 0) problems.add('quantity must be positive for ${line.productName}');
      if (line.unitPricePaise < 0) problems.add('unit price cannot be negative for ${line.productName}');
      if (line.lineTotalPaise < 0) problems.add('line total cannot be negative for ${line.productName}');
    }
    if (payments.isEmpty) problems.add('a sale needs at least one payment');
    for (final payment in payments) {
      if (payment.amountPaise <= 0) problems.add('payment amounts must be positive');
    }
    if (grandTotalPaise < 0) problems.add('grand total cannot be negative');
    if (tenderedPaise < grandTotalPaise) problems.add('payments do not cover the grand total');
    return problems;
  }

  /// JSON body queued for synchronisation. Field names follow the API contract.
  Map<String, Object?> toSyncPayload(DateTime createdAt) => {
        'clientUuid': clientUuid,
        'billNumber': billNumber,
        'branchId': branchId,
        'cashierId': cashierId,
        'customerId': customerId,
        'deviceId': deviceId,
        'createdAt': createdAt.toUtc().toIso8601String(),
        'subtotal': _rupees(subtotalPaise),
        'discountTotal': _rupees(discountPaise),
        'taxTotal': _rupees(taxPaise),
        'roundOff': _rupees(roundOffPaise),
        'grandTotal': _rupees(grandTotalPaise),
        'lines': [
          for (final l in lines)
            {
              'productId': l.productId,
              'quantity': (l.quantityMilli / 1000).toStringAsFixed(3),
              'unitPrice': _rupees(l.unitPricePaise),
              'discount': _rupees(l.discountPaise),
              'gstRate': (l.gstRateBasisPoints / 100).toStringAsFixed(2),
              'taxAmount': _rupees(l.taxPaise),
              'lineTotal': _rupees(l.lineTotalPaise),
            },
        ],
        'payments': [
          for (final p in payments)
            {
              'method': p.method.name.toUpperCase(),
              'amount': _rupees(p.amountPaise),
              'reference': p.reference,
            },
        ],
      };

  static String _rupees(int paise) => '${paise ~/ 100}.${(paise % 100).toString().padLeft(2, '0')}';
}
