import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'support/scripted_adapter.dart';

ProviderContainer _container(ScriptedHandler handler) {
  final storage = InMemorySessionStorage();
  late final AuthRepository repo;
  final api = ApiClient(
    baseUrl: 'http://test.local',
    accessToken: () async => null,
    refreshSession: () => repo.refreshSession(),
    dio: scriptedDio(handler),
  );
  repo = AuthRepository(api: api, storage: storage);
  return ProviderContainer(overrides: [
    sessionStorageProvider.overrideWithValue(storage),
    apiClientProvider.overrideWithValue(api),
    authRepositoryProvider.overrideWithValue(repo),
  ]);
}

void main() {
  testWidgets('shows the server message when sign-in is rejected', (tester) async {
    final container = _container((_) => (
          status: 401,
          body: {'error': {'code': 'UNAUTHORIZED', 'message': 'Invalid business code, e-mail or password'}},
        ));
    addTearDown(container.dispose);

    await tester.pumpWidget(UncontrolledProviderScope(
      container: container,
      child: const MaterialApp(home: LoginScreen(appTitle: 'StorePilot POS')),
    ));

    await tester.enterText(find.byKey(const Key('businessCode')), 'fresh-mart');
    await tester.enterText(find.byKey(const Key('email')), 'asha@example.com');
    await tester.enterText(find.byKey(const Key('password')), 'wrong-password');
    await tester.tap(find.byKey(const Key('signIn')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('loginError')), findsOneWidget);
    expect(find.text('Invalid business code, e-mail or password'), findsOneWidget);
  });

  testWidgets('validates empty fields without calling the server', (tester) async {
    var calls = 0;
    final container = _container((_) {
      calls++;
      return (status: 500, body: null);
    });
    addTearDown(container.dispose);

    await tester.pumpWidget(UncontrolledProviderScope(
      container: container,
      child: const MaterialApp(home: LoginScreen(appTitle: 'StorePilot POS')),
    ));
    await tester.tap(find.byKey(const Key('signIn')));
    await tester.pumpAndSettle();

    expect(find.text('Enter your business code'), findsOneWidget);
    expect(calls, 0);
  });

  testWidgets('successful sign-in moves the session to signed-in', (tester) async {
    final container = _container((_) => (
          status: 200,
          body: {
            'accessToken': 'a',
            'expiresIn': 900,
            'refreshToken': 'r',
            'refreshExpiresIn': 3600,
            'user': {
              'id': 'u1',
              'name': 'Asha',
              'email': 'asha@example.com',
              'businessId': 'b1',
              'branchId': null,
              'role': 'OWNER',
              'permissions': ['reports:read'],
            },
          },
        ));
    addTearDown(container.dispose);
    container.read(sessionControllerProvider);

    await tester.pumpWidget(UncontrolledProviderScope(
      container: container,
      child: const MaterialApp(home: LoginScreen(appTitle: 'StorePilot Owner')),
    ));
    await tester.enterText(find.byKey(const Key('businessCode')), 'fresh-mart');
    await tester.enterText(find.byKey(const Key('email')), 'asha@example.com');
    await tester.enterText(find.byKey(const Key('password')), 'Sunshine2026');
    await tester.tap(find.byKey(const Key('signIn')));
    await tester.pumpAndSettle();

    expect(container.read(sessionControllerProvider), isA<SessionSignedIn>());
  });
}
