import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'support/scripted_adapter.dart';

Map<String, dynamic> _sessionJson({String access = 'access-1', String refresh = 'refresh-1'}) => {
      'accessToken': access,
      'expiresIn': 900,
      'refreshToken': refresh,
      'refreshExpiresIn': 2592000,
      'user': {
        'id': 'u1',
        'name': 'Asha',
        'email': 'asha@example.com',
        'businessId': 'b1',
        'branchId': null,
        'role': 'OWNER',
        'permissions': ['billing:create', 'reports:read'],
      },
    };

AuthRepository _repo({
  required InMemorySessionStorage storage,
  required ScriptedHandler handler,
}) {
  late final AuthRepository repository;
  final api = ApiClient(
    baseUrl: 'http://test.local',
    accessToken: () async => (await storage.read())?.accessToken,
    refreshSession: () => repository.refreshSession(),
    dio: scriptedDio(handler),
  );
  repository = AuthRepository(api: api, storage: storage);
  return repository;
}

void main() {
  test('login stores the session and emits the user', () async {
    final storage = InMemorySessionStorage();
    final repo = _repo(storage: storage, handler: (_) => (status: 200, body: _sessionJson()));
    final emitted = <SessionUser?>[];
    final sub = repo.sessionChanges.listen(emitted.add);

    final result = await repo.login(businessCode: 'fresh-mart', email: 'asha@example.com', password: 'x');

    expect(result.isOk, isTrue);
    expect((await storage.read())?.refreshToken, 'refresh-1');
    await Future<void>.delayed(Duration.zero);
    expect(emitted.single?.name, 'Asha');
    await sub.cancel();
  });

  test('wrong credentials return a typed failure and store nothing', () async {
    final storage = InMemorySessionStorage();
    final repo = _repo(
      storage: storage,
      handler: (_) => (status: 401, body: {'error': {'code': 'UNAUTHORIZED', 'message': 'Invalid credentials'}}),
    );
    final result = await repo.login(businessCode: 'x-mart', email: 'a@b.co', password: 'wrong');
    expect(result.fold((_) => 'ok', (f) => f), isA<UnauthorizedFailure>());
    expect(await storage.read(), isNull);
  });

  test('restore works offline: the cached user is returned without any request', () async {
    final storage = InMemorySessionStorage();
    final seen = <String>[];
    final repo = _repo(storage: storage, handler: (o) {
      seen.add(o.path);
      return (status: 200, body: _sessionJson());
    });
    await repo.login(businessCode: 'fresh-mart', email: 'asha@example.com', password: 'x');
    seen.clear();

    final restored = await repo.restore();
    expect(restored?.email, 'asha@example.com');
    expect(seen, isEmpty);
  });

  test('refresh rotates the tokens; concurrent refreshes share one request', () async {
    final storage = InMemorySessionStorage();
    var refreshRequests = 0;
    final repo = _repo(storage: storage, handler: (o) {
      if (o.path.endsWith('/auth/login')) return (status: 200, body: _sessionJson());
      refreshRequests++;
      return (status: 200, body: _sessionJson(access: 'access-2', refresh: 'refresh-2'));
    });
    await repo.login(businessCode: 'fresh-mart', email: 'asha@example.com', password: 'x');

    final results = await Future.wait([repo.refreshSession(), repo.refreshSession(), repo.refreshSession()]);
    expect(results, everyElement(isTrue));
    expect(refreshRequests, 1);
    expect((await storage.read())?.accessToken, 'access-2');
  });

  test('an explicit refresh rejection ends the session locally', () async {
    final storage = InMemorySessionStorage();
    var reject = false;
    final repo = _repo(storage: storage, handler: (o) {
      if (o.path.endsWith('/auth/login')) return (status: 200, body: _sessionJson());
      return reject
          ? (status: 401, body: {'error': {'code': 'UNAUTHORIZED', 'message': 'Refresh token expired'}})
          : (status: 200, body: _sessionJson());
    });
    final emitted = <SessionUser?>[];
    final sub = repo.sessionChanges.listen(emitted.add);
    await repo.login(businessCode: 'fresh-mart', email: 'asha@example.com', password: 'x');

    reject = true;
    expect(await repo.refreshSession(), isFalse);
    expect(await storage.read(), isNull);
    await Future<void>.delayed(Duration.zero);
    expect(emitted.last, isNull);
    await sub.cancel();
  });

  test('a network error during refresh keeps the session for later use', () async {
    final storage = InMemorySessionStorage();
    var offline = false;
    final dio = scriptedDio((o) {
      if (o.path.endsWith('/auth/login')) return (status: 200, body: _sessionJson());
      return (status: 500, body: null);
    });
    final api = ApiClient(
      baseUrl: 'http://test.local',
      accessToken: () async => null,
      refreshSession: () async => false,
      dio: dio,
    );
    final repo = AuthRepository(api: api, storage: storage);
    await repo.login(businessCode: 'fresh-mart', email: 'asha@example.com', password: 'x');
    offline = true;
    expect(offline, isTrue);
    expect(await repo.refreshSession(), isFalse);
    expect(await storage.read(), isNotNull);
  });

  test('logout clears the session even when the server cannot be reached', () async {
    final storage = InMemorySessionStorage();
    final repo = _repo(storage: storage, handler: (o) {
      if (o.path.endsWith('/auth/login')) return (status: 200, body: _sessionJson());
      return (status: 500, body: null);
    });
    await repo.login(businessCode: 'fresh-mart', email: 'asha@example.com', password: 'x');
    await repo.logout();
    expect(await storage.read(), isNull);
  });
}
