import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

/// Role-specific navigation for the POS. Feature routes are added per phase
/// (billing in Phase 5, inventory in Phase 6, and so on).
GoRouter buildPosRouter() {
  return GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) => const _PosPlaceholderScreen(),
      ),
    ],
  );
}

class _PosPlaceholderScreen extends StatelessWidget {
  const _PosPlaceholderScreen();

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: Center(child: Text('StorePilot POS - Phase 1 scaffold')),
    );
  }
}
