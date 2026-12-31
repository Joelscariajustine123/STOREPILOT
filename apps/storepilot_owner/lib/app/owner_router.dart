import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

/// Owner navigation. The dashboard, login and branch routes arrive in Phase 9.
GoRouter buildOwnerRouter() {
  return GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) => const _OwnerPlaceholderScreen(),
      ),
    ],
  );
}

class _OwnerPlaceholderScreen extends StatelessWidget {
  const _OwnerPlaceholderScreen();

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: Center(child: Text('StorePilot Owner - Phase 1 scaffold')),
    );
  }
}
