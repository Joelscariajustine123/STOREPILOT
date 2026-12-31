import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'package:storepilot_pos/src/app/pos_providers.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';
import 'package:storepilot_pos/src/features/billing/billing_screen.dart';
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
  testWidgets('scan, pay in cash and receive a bill number', (tester) async {
    late PosDatabase db;
    await tester.runAsync(() async => db = await seededDatabase());
    addTearDown(() async => tester.runAsync(() => db.close()));

    await tester.pumpWidget(ProviderScope(
      overrides: [
        posDatabaseProvider.overrideWithValue(db),
        sessionControllerProvider.overrideWith(_SignedInSession.new),
      ],
      child: const MaterialApp(home: BillingScreen()),
    ));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const Key('barcodeField')), '8901234500012');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('line-$soapId')), findsOneWidget);
    expect(find.text('Neem Soap 100g'), findsOneWidget);

    await tester.tap(find.byKey(const Key('checkout')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('balance')), findsOneWidget);
    expect(find.text('Balance due: ₹40.00'), findsOneWidget);
    await tester.tap(find.byKey(const Key('addPayment')));
    await tester.pumpAndSettle();
    expect(find.text('Change: ₹0.00'), findsOneWidget);

    await tester.tap(find.byKey(const Key('completePayment')));
    await tester.pumpAndSettle();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();

    expect(find.text('Bill MAIN-000001 saved'), findsOneWidget);
    expect(find.byKey(const Key('line-$soapId')), findsNothing);
  });

  testWidgets('a card payment larger than the balance is refused', (tester) async {
    late PosDatabase db;
    await tester.runAsync(() async => db = await seededDatabase());
    addTearDown(() async => tester.runAsync(() => db.close()));

    await tester.pumpWidget(ProviderScope(
      overrides: [
        posDatabaseProvider.overrideWithValue(db),
        sessionControllerProvider.overrideWith(_SignedInSession.new),
      ],
      child: const MaterialApp(home: BillingScreen()),
    ));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('barcodeField')), '8901234500012');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('checkout')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('paymentMethod')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('CARD').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('paymentAmount')), '100.00');
    await tester.tap(find.byKey(const Key('addPayment')));
    await tester.pumpAndSettle();

    expect(find.text('Card and UPI payments cannot exceed the balance due'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.byKey(const Key('completePayment'))).onPressed, isNull);
  });
}
