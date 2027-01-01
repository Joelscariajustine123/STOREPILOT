import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'admin_api.dart';
import 'admin_models.dart';

/// Holds the operator session in memory. Null means signed out.
class AdminSessionNotifier extends Notifier<AdminSession?> {
  @override
  AdminSession? build() => null;

  void start(AdminSession session) => state = session;

  void end() => state = null;
}

final NotifierProvider<AdminSessionNotifier, AdminSession?> adminSessionProvider =
    NotifierProvider<AdminSessionNotifier, AdminSession?>(AdminSessionNotifier.new);

final Provider<AdminApi> adminApiProvider = Provider<AdminApi>((ref) {
  return AdminApi(
    ApiClient(
      baseUrl: AppConfig.apiBaseUrl,
      accessToken: () async => ref.read(adminSessionProvider)?.accessToken,
      // Operator sessions are short-lived and are not renewed silently: a 401 signs the operator out.
      refreshSession: () async => false,
    ),
  );
});

/// Business list for the home screen. Invalidate after any change.
final FutureProvider<Result<List<AdminBusiness>>> businessesProvider =
    FutureProvider<Result<List<AdminBusiness>>>((ref) => ref.watch(adminApiProvider).businesses());

final businessDetailProvider = FutureProvider.family<Result<AdminBusiness>, String>(
  (ref, id) => ref.watch(adminApiProvider).business(id),
);
