import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'package:storepilot_pos/src/app/pos_providers.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';
import 'package:storepilot_pos/src/domain/enums.dart';
import 'package:storepilot_pos/src/domain/sale_draft.dart';
import 'package:storepilot_pos/src/features/billing/billing_controller.dart';
import 'support/pos_test_helpers.dart';

class _SignedInSession extends SessionController {
  @override
  SessionState build() => const SessionSignedIn(SessionUser(
        id: cashierId,
        name: 'Asha',
        email: 'asha@example.com',
        businessId: 'b1',
        role: 'CASHIER',
        permissions: ['billing:create'],
      ));
}

void main() {
  late PosDatabase db;
  late ProviderContainer container;

  setUp(() async {
    db = await seededDatabase();
    container = ProviderContainer(overrides: [
      posDatabaseProvider.overrideWithValue(db),
      sessionControllerProvider.overrideWith(_SignedInSession.new),
    ]);
  });

  tearDown(() async {
    container.dispose();
    await db.close();
  });

  BillingController controller() => container.read(billingControllerProvider.notifier);
  BillingState state() => container.read(billingControllerProvider);

  test('an unknown barcode shows a message and leaves the cart unchanged', () async {
    await controller().addByBarcode('0000000000000');
    expect(state().message, 'No product found for barcode 0000000000000');
    expect(state().cart.isEmpty, isTrue);
  });

  test('a scanned product is added to the cart', () async {
    await controller().addByBarcode('8901234500012');
    expect(state().cart.lines.single.productName, 'Neem Soap 100g');
    expect(state().cart.totals.grandTotalPaise, 4000);
  });

  test('checkout with exact cash saves the bill, numbers it, clears the cart and deducts stock', () async {
    await controller().addByBarcode('8901234500012');
    final ok = await controller().checkout([const PaymentDraft(method: PaymentMethod.cash, amountPaise: 4000)]);

    expect(ok, isTrue);
    expect(state().lastBillNumber, 'MAIN-000001');
    expect(state().cart.isEmpty, isTrue);
    expect(state().message, isNull);
    expect(await db.productDao.stockFor(soapId), 19000);
    expect((await db.outboxDao.pending()).single.entityType, 'sale');
  });

  test('bill numbers are consecutive across sales', () async {
    for (var i = 0; i < 2; i++) {
      await controller().addByBarcode('8901234500012');
      await controller().checkout([const PaymentDraft(method: PaymentMethod.upi, amountPaise: 4000)]);
    }
    expect(state().lastBillNumber, 'MAIN-000002');
  });

  test('an underpaid bill is rejected, the cart is kept and no number is consumed', () async {
    await controller().addByBarcode('8901234500012');
    final ok = await controller().checkout([const PaymentDraft(method: PaymentMethod.cash, amountPaise: 1000)]);

    expect(ok, isFalse);
    expect(state().message, 'payments do not cover the grand total');
    expect(state().cart.isEmpty, isFalse);

    await controller().checkout([const PaymentDraft(method: PaymentMethod.cash, amountPaise: 4000)]);
    expect(state().lastBillNumber, 'MAIN-000001');
  });

  test('checkout with an empty cart is refused', () async {
    final ok = await controller().checkout([const PaymentDraft(method: PaymentMethod.cash, amountPaise: 100)]);
    expect(ok, isFalse);
    expect(state().message, 'Add at least one item before checkout');
  });

  test('quantity formatting drops trailing zeros', () {
    expect(formatQuantity(2000), '2');
    expect(formatQuantity(1250), '1.25');
    expect(formatQuantity(250), '0.25');
    expect(formatQuantity(1001), '1.001');
  });
}
