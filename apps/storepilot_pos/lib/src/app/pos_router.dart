import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../features/billing/billing_screen.dart';
import '../features/home/home_screen.dart';
import '../features/products/products_screen.dart';

/// Role-based routing for the POS. Only users holding `billing:create` may enter.
final Provider<GoRouter> posRouterProvider = Provider<GoRouter>((ref) {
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
        SessionSignedIn(:final user) when !user.can(Permissions.billingCreate) =>
          (location == '/no-access' || location == '/profile') ? null : '/no-access',
        SessionSignedIn(:final user) when location == '/products' && !user.can(Permissions.inventoryRead) => '/',
        SessionSignedIn() => (location == '/login' || location == '/splash' || location == '/no-access') ? '/' : null,
      };
    },
    routes: [
      GoRoute(path: '/splash', builder: (context, state) => const SplashScreen()),
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(appTitle: 'StorePilot POS'),
      ),
      GoRoute(path: '/no-access', builder: (context, state) => const AccessDeniedScreen()),
      GoRoute(path: '/', builder: (context, state) => const PosHomeScreen()),
      GoRoute(path: '/billing', builder: (context, state) => const BillingScreen()),
      GoRoute(path: '/products', builder: (context, state) => const ProductsScreen()),
      GoRoute(path: '/profile', builder: (context, state) => const ProfileScreen(appName: 'StorePilot POS')),
    ],
  );
});
