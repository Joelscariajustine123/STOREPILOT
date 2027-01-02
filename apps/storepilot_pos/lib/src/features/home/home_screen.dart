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
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (user != null) ...[
            Text(
              'Hello, ${user.name}',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 4),
            Text(
              user.role,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
            ),
            const SizedBox(height: 20),
          ],
          _SyncCard(openSync: openSync, onSync: () => _syncNow(context, ref)),
          const SizedBox(height: 20),
          FilledButton.icon(
            key: const Key('newBill'),
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(72), textStyle: const TextStyle(fontSize: 18)),
            onPressed: () => context.go('/billing'),
            icon: const Icon(Icons.point_of_sale, size: 28),
            label: const Text('New bill'),
          ),
          const SizedBox(height: 12),
          if (user?.can(Permissions.inventoryRead) ?? false)
            OutlinedButton.icon(
              key: const Key('openStock'),
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(60)),
              onPressed: () => context.go('/products'),
              icon: const Icon(Icons.inventory_2_outlined),
              label: const Text('Products and stock'),
            ),
        ],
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

/// Sync status with a coloured icon: green when everything is uploaded, amber when waiting.
class _SyncCard extends StatelessWidget {
  const _SyncCard({required this.openSync, required this.onSync});

  final AsyncValue<int> openSync;
  final VoidCallback onSync;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pending = openSync.value ?? 0;
    final waiting = pending > 0;
    final color = waiting ? StorePilotColors.warning : StorePilotColors.success;
    return Card(
      elevation: 0,
      color: theme.colorScheme.surfaceContainerHighest,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: ListTile(
        contentPadding: const EdgeInsets.fromLTRB(18, 10, 10, 10),
        leading: CircleAvatar(
          backgroundColor: color.withValues(alpha: 0.15),
          child: Icon(waiting ? Icons.cloud_upload_outlined : Icons.cloud_done_outlined, color: color),
        ),
        title: const Text('Synchronisation', style: TextStyle(fontWeight: FontWeight.w600)),
        subtitle: openSync.when(
          data: (count) => Text(count == 0 ? 'All transactions are synced' : '$count waiting to sync'),
          loading: () => const Text('Checking…'),
          error: (_, __) => const Text('Unavailable'),
        ),
        trailing: TextButton(
          key: const Key('syncNow'),
          onPressed: onSync,
          child: const Text('Sync now'),
        ),
      ),
    );
  }
}
