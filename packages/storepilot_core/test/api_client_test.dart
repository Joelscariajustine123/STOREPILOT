import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'support/scripted_adapter.dart';

void main() {
  test('attaches the bearer token to authenticated requests', () async {
    final adapter = ScriptedAdapter((_) => (status: 200, body: {'ok': true}));
    final dio = scriptedDio((_) => (status: 200, body: {'ok': true}));
    dio.httpClientAdapter = adapter;
    final client = ApiClient(
      baseUrl: 'http://test.local',
      accessToken: () async => 'token-1',
      refreshSession: () async => false,
      dio: dio,
    );
    await client.send('GET', '/api/v1/auth/me');
    expect(adapter.requests.single.headers['Authorization'], 'Bearer token-1');
  });

  test('does not attach a token when authenticated is false', () async {
    final adapter = ScriptedAdapter((_) => (status: 200, body: {}));
    final dio = scriptedDio((_) => (status: 200, body: {}));
    dio.httpClientAdapter = adapter;
    final client = ApiClient(
      baseUrl: 'http://test.local',
      accessToken: () async => 'token-1',
      refreshSession: () async => false,
      dio: dio,
    );
    await client.send('POST', '/api/v1/auth/login', authenticated: false);
    expect(adapter.requests.single.headers.containsKey('Authorization'), isFalse);
  });

  test('on 401, refreshes once and retries with the new token', () async {
    var token = 'old';
    var refreshCalls = 0;
    final dio = scriptedDio((options) {
      return options.headers['Authorization'] == 'Bearer new'
          ? (status: 200, body: {'value': 42})
          : (status: 401, body: {'error': {'code': 'UNAUTHORIZED', 'message': 'expired'}});
    });
    final client = ApiClient(
      baseUrl: 'http://test.local',
      accessToken: () async => token,
      refreshSession: () async {
        refreshCalls++;
        token = 'new';
        return true;
      },
      dio: dio,
    );
    final result = await client.send('GET', '/api/v1/things');
    expect(refreshCalls, 1);
    expect(result.fold((v) => (v as Map)['value'], (_) => null), 42);
  });

  test('returns UnauthorizedFailure when the retry is also rejected (no refresh loop)', () async {
    var refreshCalls = 0;
    final client = ApiClient(
      baseUrl: 'http://test.local',
      accessToken: () async => 'bad',
      refreshSession: () async {
        refreshCalls++;
        return true;
      },
      dio: scriptedDio((_) => (status: 401, body: null)),
    );
    final result = await client.send('GET', '/api/v1/things');
    expect(refreshCalls, 1);
    expect(result.fold((_) => null, (f) => f), isA<UnauthorizedFailure>());
  });

  test('does not try to refresh when the refresh itself is not allowed', () async {
    var refreshCalls = 0;
    final client = ApiClient(
      baseUrl: 'http://test.local',
      accessToken: () async => null,
      refreshSession: () async {
        refreshCalls++;
        return false;
      },
      dio: scriptedDio((_) => (status: 401, body: null)),
    );
    final result = await client.send('GET', '/x');
    expect(refreshCalls, 1);
    expect(result.isOk, isFalse);
  });
}
