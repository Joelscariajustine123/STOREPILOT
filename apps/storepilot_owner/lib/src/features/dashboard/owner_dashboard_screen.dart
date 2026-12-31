import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';

/// Owner start screen. Sales, stock and cash cards arrive with Phase 8 (reports) and Phase 9 (owner app).
class OwnerDashboardScreen extends ConsumerWidget {
  const OwnerDashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionControllerProvider);
    final user = session is SessionSignedIn ? session.user : null;

    return Scaffold(
      appBar: AppBar(
        title: const Text('StorePilot Owner'),
        actions: [
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(sessionControllerProvider.notifier).logout(),
          ),
        ],
      ),
      body: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (user != null)
              Text('Welcome, ${user.name}', key: const Key('welcome'), style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            const Text('Sales, stock and cash overview will appear here.'),
          ],
        ),
      ),
    );
  }
}
