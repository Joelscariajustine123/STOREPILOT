import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'package:uuid/uuid.dart';
import '../../app/pos_providers.dart';
import '../../data/local/pos_database.dart';
import '../../domain/cart.dart';
import '../../domain/sale_draft.dart';

class BillingState {
  const BillingState({this.cart = const Cart(), this.busy = false, this.message, this.lastBillNumber});

  final Cart cart;
  final bool busy;

  /// Message for the cashier (a rejected scan, an invalid payment, a failed save).
  final String? message;

  /// Bill number of the most recent successful sale.
  final String? lastBillNumber;
}

/// Drives the billing screen: builds the cart, then saves the bill locally in one step.
class BillingController extends Notifier<BillingState> {
  static const Uuid _uuid = Uuid();

  @override
  BillingState build() => const BillingState();

  void _set(Cart cart, {String? message, String? lastBillNumber}) =>
      state = BillingState(cart: cart, message: message, lastBillNumber: lastBillNumber);

  Future<void> addByBarcode(String code) async {
    final product = await ref.read(productRepositoryProvider).findByBarcode(code);
    if (product == null) {
      _set(state.cart, message: 'No product found for barcode $code');
      return;
    }
    addProduct(product);
  }

  void addProduct(Product product) => _set(state.cart.addProduct(
        productId: product.id,
        productName: product.name,
        unitPricePaise: product.sellingPricePaise,
        gstRateBasisPoints: product.gstRateBasisPoints,
      ));

  void setQuantity(String productId, int quantityMilli) =>
      _set(state.cart.setQuantity(productId, quantityMilli));

  void setDiscount(String productId, int discountPaise) =>
      _set(state.cart.setDiscount(productId, discountPaise));

  void removeLine(String productId) => _set(state.cart.remove(productId));

  void clearCart() => _set(const Cart());

  /// Saves the bill. Returns true when a bill was recorded.
  Future<bool> checkout(List<PaymentDraft> payments) async {
    final cart = state.cart;
    if (cart.isEmpty) {
      _set(cart, message: 'Add at least one item before checkout');
      return false;
    }
    final session = ref.read(sessionControllerProvider);
    if (session is! SessionSignedIn) {
      _set(cart, message: 'Your session has ended. Please sign in again.');
      return false;
    }
    final terminal = ref.read(terminalConfigProvider);
    final totals = cart.totals;
    final cashierId = session.user.id;

    try {
      final result = await ref.read(salesRepositoryProvider).checkout(
            prefix: terminal.billPrefix,
            clientUuid: _uuid.v4(),
            build: (billNumber) => SaleDraft(
              clientUuid: _uuid.v4(),
              billNumber: billNumber,
              cashierId: cashierId,
              branchId: terminal.branchId,
              deviceId: terminal.deviceId,
              lines: [
                for (final line in cart.lines)
                  SaleLineDraft(
                    productId: line.productId,
                    productName: line.productName,
                    quantityMilli: line.quantityMilli,
                    unitPricePaise: line.unitPricePaise,
                    discountPaise: line.discountPaise,
                    gstRateBasisPoints: line.gstRateBasisPoints,
                    taxPaise: line.taxPaise,
                    lineTotalPaise: line.lineTotalPaise,
                  ),
              ],
              payments: payments,
              subtotalPaise: totals.subtotalPaise,
              discountPaise: totals.discountPaise,
              taxPaise: totals.taxPaise,
              roundOffPaise: totals.roundOffPaise,
              grandTotalPaise: totals.grandTotalPaise,
            ),
          );
      _set(const Cart(), lastBillNumber: result.sale.billNumber);
      return true;
    } on InvalidSaleException catch (error) {
      _set(cart, message: error.problems.first);
      return false;
    } catch (_) {
      _set(cart, message: 'The bill could not be saved. Nothing was recorded; try again.');
      return false;
    }
  }
}

final NotifierProvider<BillingController, BillingState> billingControllerProvider =
    NotifierProvider<BillingController, BillingState>(BillingController.new);

/// Quantity in thousandths as shown to the cashier: 2 -> "2", 1.5 -> "1.5", 0.250 -> "0.25".
String formatQuantity(int milli) {
  final whole = milli ~/ 1000;
  final fraction = (milli % 1000).toString().padLeft(3, '0').replaceFirst(RegExp(r'0+$'), '');
  return fraction.isEmpty ? '$whole' : '$whole.$fraction';
}
