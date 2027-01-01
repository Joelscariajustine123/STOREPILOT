import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../data/sync/sync_service.dart';
import '../../app/pos_providers.dart';
import '../../app/sync_providers.dart';

/// POS start screen: signed-in identity, offline data counts and sync status.
class PosHomeScreen extends ConsumerWidget {
  const PosHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionControllerProvider);
    final user = session is SessionSignedIn ? session.user : null;
    final openSync = ref.watch(openSyncCountProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('StorePilot POS'),
        actions: [
          IconButton(
            key: const Key('openProfile'),
            tooltip: 'My profile',
            icon: const Icon(Icons.account_circle_outlined),
            onPressed: () => context.go('/profile'),
          ),
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(sessionControllerProvider.notifier).logout(),
          ),
        ],
      ),
      body: Padding(
        padding: const EdgeInsets.all(24),
        child: ListView(
          children: [
            if (user != null) Text('Signed in as ${user.name} (${user.role})', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 16),
            Card(
              child: ListTile(
                leading: const Icon(Icons.sync),
                title: const Text('Synchronisation'),
                subtitle: openSync.when(
                  data: (count) => Text(count == 0 ? 'All transactions are synced' : '$count waiting to sync'),
                  loading: () => const Text('Checking…'),
                  error: (_, __) => const Text('Unavailable'),
                ),
                trailing: TextButton(
                  key: const Key('syncNow'),
                  onPressed: () => _syncNow(context, ref),
                  child: const Text('Sync now'),
                ),
              ),
            ),
            const SizedBox(height: 16),
            FilledButton.icon(
              key: const Key('newBill'),
              onPressed: () => context.go('/billing'),
              icon: const Icon(Icons.point_of_sale),
              label: const Text('New bill'),
            ),
            const SizedBox(height: 12),
            if (user?.can(Permissions.inventoryRead) ?? false)
              OutlinedButton.icon(
                key: const Key('openStock'),
                onPressed: () => context.go('/products'),
                icon: const Icon(Icons.inventory_2_outlined),
                label: const Text('Products and stock'),
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _syncNow(BuildContext context, WidgetRef ref) async {
    final messenger = ScaffoldMessenger.of(context);
    final report = await ref.read(syncServiceProvider).syncOnce();
    final text = switch (report) {
      null => 'A sync is already running',
      SyncReport(:final error?) => 'Offline: $error',
      SyncReport(:final needsReview) when needsReview > 0 =>
        '${report.synced} synced, $needsReview need review',
      SyncReport() => 'Synced. Catalogue refreshed.',
    };
    messenger.showSnackBar(SnackBar(content: Text(text)));
  }
}
