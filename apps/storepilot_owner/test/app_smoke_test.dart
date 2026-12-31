import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_owner/app/owner_app.dart';

void main() {
  testWidgets('Owner app boots to the scaffold screen', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: OwnerApp()));
    await tester.pumpAndSettle();
    expect(find.text('StorePilot Owner - Phase 1 scaffold'), findsOneWidget);
  });
}
