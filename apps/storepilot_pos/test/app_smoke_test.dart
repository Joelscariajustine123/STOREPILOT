import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_pos/app/pos_app.dart';

void main() {
  testWidgets('POS app boots to the scaffold screen', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: PosApp()));
    await tester.pumpAndSettle();
    expect(find.text('StorePilot POS - Phase 1 scaffold'), findsOneWidget);
  });
}
