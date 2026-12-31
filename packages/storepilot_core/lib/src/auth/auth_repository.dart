import 'dart:async';
import '../errors/failure.dart';
import '../errors/result.dart';
import '../network/api_client.dart';
import '../network/api_endpoints.dart';
import 'auth_session.dart';
import 'session_storage.dart';
import 'session_user.dart';

/// Owns sign-in, offline session restore, token refresh and sign-out.
///
/// Offline-first: [restore] returns the cached user without contacting the server.
/// The access token is renewed lazily, on the first 401, so a device that was
/// offline yesterday can still open the POS today.
class AuthRepository {
  AuthRepository({required ApiClient api, required SessionStorage storage})
      : _api = api,
        _storage = storage;

  final ApiClient _api;
  final SessionStorage _storage;
  final StreamController<SessionUser?> _changes = StreamController<SessionUser?>.broadcast();
  Future<bool>? _inflightRefresh;

  /// Emits the current user on sign-in and null on sign-out or forced sign-out.
  Stream<SessionUser?> get sessionChanges => _changes.stream;

  Future<Result<SessionUser>> login({
    required String businessCode,
    required String email,
    required String password,
  }) async {
    final result = await _api.send(
      'POST',
      ApiEndpoints.login,
      body: {'businessCode': businessCode, 'email': email, 'password': password},
      authenticated: false,
    );
    return switch (result) {
      Ok(:final value) => _persist(AuthSession.fromJson(value! as Map<String, dynamic>)),
      Err(:final failure) => Err(failure),
    };
  }

  /// Returns the cached signed-in user without any network call, or null.
  Future<SessionUser?> restore() async => (await _storage.read())?.user;

  /// Renews the access token. Concurrent callers share one request.
  Future<bool> refreshSession() => _inflightRefresh ??= _doRefresh().whenComplete(() => _inflightRefresh = null);

  Future<void> logout() async {
    final stored = await _storage.read();
    if (stored != null) {
      // Best effort: the local session is cleared even if the server is unreachable.
      await _api.send(
        'POST',
        ApiEndpoints.logout,
        body: {'refreshToken': stored.refreshToken},
        authenticated: false,
      );
    }
    await _clearLocal();
  }

  Future<bool> _doRefresh() async {
    final stored = await _storage.read();
    if (stored == null) return false;

    final result = await _api.send(
      'POST',
      ApiEndpoints.refresh,
      body: {'refreshToken': stored.refreshToken},
      authenticated: false,
    );
    switch (result) {
      case Ok(:final value):
        final session = AuthSession.fromJson(value! as Map<String, dynamic>);
        await _persist(session);
        return true;
      case Err(:final failure):
        // Only an explicit rejection ends the session. A network error keeps it,
        // so the user can keep working offline and retry later.
        if (failure is UnauthorizedFailure) await _clearLocal();
        return false;
    }
  }

  Future<Result<SessionUser>> _persist(AuthSession session) async {
    await _storage.write(
      StoredSession(accessToken: session.accessToken, refreshToken: session.refreshToken, user: session.user),
    );
    _changes.add(session.user);
    return Ok(session.user);
  }

  Future<void> _clearLocal() async {
    await _storage.clear();
    _changes.add(null);
  }

  Future<void> dispose() => _changes.close();
}
