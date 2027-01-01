import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../features/dashboard/owner_dashboard_screen.dart';
import '../features/reports/reports_screen.dart';
import '../features/sales/sales_screen.dart';

/// Owner routing. The dashboard needs `reports:read`; everyone else sees AccessDenied.
final Provider<GoRouter> ownerRouterProvider = Provider<GoRouter>((ref) {
  final refresh = ValueNotifier<int>(0);
  ref.listen<SessionState>(sessionControllerProvider, (_, __) => refresh.value++);
  ref.onDispose(refresh.dispose);

  return GoRouter(
    initialLocation: '/',
    refreshListenable: refresh,
    redirect: (context, state) {
      final location = state.matchedLocation;
      final session = ref.read(sessionControllerProvider);
      return switch (session) {
        SessionLoading() => location == '/splash' ? null : '/splash',
        SessionSignedOut() => location == '/login' ? null : '/login',
        SessionSignedIn(:final user) when !user.can(Permissions.reportsRead) =>
          (location == '/no-access' || location == '/profile') ? null : '/no-access',
        SessionSignedIn() => (location == '/login' || location == '/splash' || location == '/no-access') ? '/' : null,
      };
    },
    routes: [
      GoRoute(path: '/splash', builder: (context, state) => const SplashScreen()),
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(appTitle: 'StorePilot Owner'),
      ),
      GoRoute(path: '/no-access', builder: (context, state) => const AccessDeniedScreen()),
      GoRoute(path: '/', builder: (context, state) => const OwnerDashboardScreen()),
      GoRoute(path: '/sales', builder: (context, state) => const SalesScreen()),
      GoRoute(path: '/reports', builder: (context, state) => const ReportsScreen()),
      GoRoute(path: '/profile', builder: (context, state) => const ProfileScreen(appName: 'StorePilot Owner')),
    ],
  );
});
