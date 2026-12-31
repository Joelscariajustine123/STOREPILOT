import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'support/scripted_adapter.dart';
import 'package:storepilot_owner/src/app/owner_app.dart';

Map<String, dynamic> _session(List<String> permissions) => {
      'accessToken': 'a',
      'expiresIn': 900,
      'refreshToken': 'r',
      'refreshExpiresIn': 3600,
      'user': {
        'id': 'u1',
        'name': 'Ravi',
        'email': 'ravi@example.com',
        'businessId': 'b1',
        'branchId': null,
        'role': 'OWNER',
        'permissions': permissions,
      },
    };

ProviderContainer _container({required InMemorySessionStorage storage, required List<String> permissions}) {
  late final AuthRepository repo;
  final api = ApiClient(
    baseUrl: 'http://test.local',
    accessToken: () async => (await storage.read())?.accessToken,
    refreshSession: () => repo.refreshSession(),
    dio: scriptedDio((o) => o.path.endsWith('/auth/login')
        ? (status: 200, body: _session(permissions))
        : (status: 500, body: null)),
  );
  repo = AuthRepository(api: api, storage: storage);
  return ProviderContainer(overrides: [
    sessionStorageProvider.overrideWithValue(storage),
    apiClientProvider.overrideWithValue(api),
    authRepositoryProvider.overrideWithValue(repo),
  ]);
}

Future<void> _pumpApp(WidgetTester tester, ProviderContainer container) async {
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const OwnerApp()));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('signed-out owner lands on sign-in, then reaches the dashboard after login', (tester) async {
    final container = _container(storage: InMemorySessionStorage(), permissions: [Permissions.reportsRead]);
    addTearDown(container.dispose);
    await _pumpApp(tester, container);

    expect(find.byKey(const Key('signIn')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('businessCode')), 'fresh-mart');
    await tester.enterText(find.byKey(const Key('email')), 'ravi@example.com');
    await tester.enterText(find.byKey(const Key('password')), 'Sunshine2026');
    await tester.tap(find.byKey(const Key('signIn')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('welcome')), findsOneWidget);
    expect(find.text('Welcome, Ravi'), findsOneWidget);
  });

  testWidgets('a user without reports:read sees access denied instead of the dashboard', (tester) async {
    final storage = InMemorySessionStorage();
    await storage.write(const StoredSession(
      accessToken: 'a',
      refreshToken: 'r',
      user: SessionUser(
        id: 'u2',
        name: 'Cashier',
        email: 'c@example.com',
        businessId: 'b1',
        role: 'CASHIER',
        permissions: ['billing:create'],
      ),
    ));
    final container = _container(storage: storage, permissions: const []);
    addTearDown(container.dispose);
    await _pumpApp(tester, container);

    expect(find.text('Your role does not have access to this application.'), findsOneWidget);
    expect(find.byKey(const Key('welcome')), findsNothing);
  });

  testWidgets('a restored session opens the dashboard without a sign-in', (tester) async {
    final storage = InMemorySessionStorage();
    await storage.write(const StoredSession(
      accessToken: 'a',
      refreshToken: 'r',
      user: SessionUser(
        id: 'u1',
        name: 'Ravi',
        email: 'ravi@example.com',
        businessId: 'b1',
        role: 'OWNER',
        permissions: ['reports:read'],
      ),
    ));
    final container = _container(storage: storage, permissions: const []);
    addTearDown(container.dispose);
    await _pumpApp(tester, container);

    expect(find.byKey(const Key('welcome')), findsOneWidget);
  });
}
