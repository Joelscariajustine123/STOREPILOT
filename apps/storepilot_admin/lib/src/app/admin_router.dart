import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../data/admin_providers.dart';
import '../features/auth/admin_login_screen.dart';
import '../features/businesses/business_detail_screen.dart';
import '../features/businesses/businesses_screen.dart';
import '../features/businesses/create_business_screen.dart';

/// Operators see the business list after sign-in. Everything else redirects to sign-in.
final Provider<GoRouter> adminRouterProvider = Provider<GoRouter>((ref) {
  final refresh = ValueNotifier<int>(0);
  ref.listen(adminSessionProvider, (_, __) => refresh.value++);
  ref.onDispose(refresh.dispose);

  return GoRouter(
    initialLocation: '/',
    refreshListenable: refresh,
    redirect: (context, state) {
      final signedIn = ref.read(adminSessionProvider) != null;
      final onLogin = state.matchedLocation == '/login';
      if (!signedIn) return onLogin ? null : '/login';
      return onLogin ? '/' : null;
    },
    routes: [
      GoRoute(path: '/login', builder: (context, state) => const AdminLoginScreen()),
      GoRoute(path: '/', builder: (context, state) => const BusinessesScreen()),
      GoRoute(path: '/businesses/new', builder: (context, state) => const CreateBusinessScreen()),
      GoRoute(
        path: '/businesses/:id',
        builder: (context, state) => BusinessDetailScreen(businessId: state.pathParameters['id']!),
      ),
    ],
  );
});
