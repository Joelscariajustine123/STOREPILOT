import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'package:storepilot_owner/src/app/owner_app.dart';

void main() {
  testWidgets('the owner app builds and asks a signed-out user to sign in', (tester) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [sessionStorageProvider.overrideWithValue(InMemorySessionStorage())],
      child: const OwnerApp(),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('signIn')), findsOneWidget);
  });
}
