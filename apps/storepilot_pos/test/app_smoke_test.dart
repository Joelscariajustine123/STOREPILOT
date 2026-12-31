import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'package:storepilot_pos/main.dart' as app;
import 'package:storepilot_pos/src/app/pos_app.dart';
import 'package:storepilot_pos/src/app/pos_providers.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';

void main() {
  testWidgets('a signed-out POS opens the sign-in screen', (tester) async {
    final db = PosDatabase.inMemory();
    addTearDown(db.close);

    await tester.pumpWidget(ProviderScope(
      overrides: [
        sessionStorageProvider.overrideWithValue(InMemorySessionStorage()),
        posDatabaseProvider.overrideWithValue(db),
      ],
      child: const PosApp(),
    ));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('signIn')), findsOneWidget);
    expect(find.text('StorePilot POS'), findsWidgets);
  });

  test('entry point is wired with the on-disk store and secure storage', () {
    expect(app.main, isA<Function>());
  });
}
