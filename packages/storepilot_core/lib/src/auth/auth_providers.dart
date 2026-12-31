import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config/app_config.dart';
import '../network/api_client.dart';
import 'auth_repository.dart';
import 'session_controller.dart';
import 'session_storage.dart';

/// Override in each app's `main()` with a real [SecureSessionStorage].
final sessionStorageProvider = Provider<SessionStorage>(
  (ref) => throw UnimplementedError('Override sessionStorageProvider in main()'),
);

final Provider<String> apiBaseUrlProvider = Provider<String>((ref) => AppConfig.apiBaseUrl);

final Provider<ApiClient> apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(
    baseUrl: ref.watch(apiBaseUrlProvider),
    accessToken: () async => (await ref.read(sessionStorageProvider).read())?.accessToken,
    refreshSession: () => ref.read(authRepositoryProvider).refreshSession(),
  );
});

final Provider<AuthRepository> authRepositoryProvider = Provider<AuthRepository>((ref) {
  final repository = AuthRepository(
    api: ref.watch(apiClientProvider),
    storage: ref.watch(sessionStorageProvider),
  );
  ref.onDispose(repository.dispose);
  return repository;
});

final sessionControllerProvider = NotifierProvider<SessionController, SessionState>(SessionController.new);
