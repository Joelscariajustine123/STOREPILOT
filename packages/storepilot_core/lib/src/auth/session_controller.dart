import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../errors/failure.dart';
import '../errors/result.dart';
import 'auth_providers.dart';
import 'session_user.dart';

sealed class SessionState {
  const SessionState();
}

/// Restoring the cached session at start-up.
final class SessionLoading extends SessionState {
  const SessionLoading();
}

final class SessionSignedOut extends SessionState {
  const SessionSignedOut();
}

final class SessionSignedIn extends SessionState {
  const SessionSignedIn(this.user);
  final SessionUser user;
}

/// Application-wide sign-in state. Routers redirect on changes.
class SessionController extends Notifier<SessionState> {
  @override
  SessionState build() {
    final repository = ref.watch(authRepositoryProvider);
    final subscription = repository.sessionChanges.listen((user) {
      state = user == null ? const SessionSignedOut() : SessionSignedIn(user);
    });
    ref.onDispose(subscription.cancel);
    unawaited(_restore());
    return const SessionLoading();
  }

  Future<void> _restore() async {
    final user = await ref.read(authRepositoryProvider).restore();
    if (!ref.mounted) return;
    state = user == null ? const SessionSignedOut() : SessionSignedIn(user);
  }

  /// Returns null on success, or the failure to show the user.
  Future<Failure?> login({required String businessCode, required String email, required String password}) async {
    final result = await ref
        .read(authRepositoryProvider)
        .login(businessCode: businessCode, email: email, password: password);
    return switch (result) {
      Ok<SessionUser>() => null,
      Err<SessionUser>(:final failure) => failure,
    };
  }

  Future<void> logout() => ref.read(authRepositoryProvider).logout();
}
