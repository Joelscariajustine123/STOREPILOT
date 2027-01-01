import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../data/admin_models.dart';
import '../../data/admin_providers.dart';
import '../common.dart';

/// Every business with its owners and transaction totals.
class BusinessesScreen extends ConsumerWidget {
  const BusinessesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final businesses = ref.watch(businessesProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Businesses'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh),
            onPressed: () => ref.invalidate(businessesProvider),
          ),
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(adminSessionProvider.notifier).end(),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => context.push('/businesses/new'),
        icon: const Icon(Icons.add_business_outlined),
        label: const Text('Add business'),
      ),
      body: businesses.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => ErrorPanel(
          message: 'Businesses could not be loaded.',
          onRetry: () => ref.invalidate(businessesProvider),
        ),
        data: (result) => switch (result) {
          Err(:final failure) => failure is UnauthorizedFailure
              ? const SizedBox.shrink()
              : ErrorPanel(message: failure.message, onRetry: () => ref.invalidate(businessesProvider)),
          Ok(:final value) => _BusinessList(businesses: value),
        },
      ),
    );
  }
}

class _BusinessList extends ConsumerWidget {
  const _BusinessList({required this.businesses});

  final List<AdminBusiness> businesses;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final active = businesses.where((b) => b.isActive).length;
    final bills = businesses.fold<int>(0, (sum, b) => sum + b.totals.bills);
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(businessesProvider);
        await ref.read(businessesProvider.future);
      },
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
        children: [
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _SummaryTile(label: 'Businesses', value: '${businesses.length}', detail: '$active active'),
              _SummaryTile(label: 'Net sales, all businesses', value: sumNet(businesses).display, detail: '$bills bills'),
            ],
          ),
          const SizedBox(height: 20),
          Text('All businesses', style: theme.textTheme.titleMedium),
          const SizedBox(height: 8),
          if (businesses.isEmpty)
            const Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: Text('No businesses yet. Add the first one with the button below.')),
            ),
          for (final business in businesses) _BusinessCard(business: business),
        ],
      ),
    );
  }
}

class _SummaryTile extends StatelessWidget {
  const _SummaryTile({required this.label, required this.value, required this.detail});

  final String label;
  final String value;
  final String detail;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SizedBox(
      width: 260,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
              const SizedBox(height: 6),
              Text(value, style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: 2),
              Text(detail, style: theme.textTheme.bodySmall),
            ],
          ),
        ),
      ),
    );
  }
}

class _BusinessCard extends StatelessWidget {
  const _BusinessCard({required this.business});

  final AdminBusiness business;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final totals = business.totals;
    final owner = business.owners.isEmpty ? 'No owner' : business.owners.first.name;
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        contentPadding: const EdgeInsets.fromLTRB(16, 10, 12, 10),
        onTap: () => context.push('/businesses/${business.id}'),
        title: Row(
          children: [
            Expanded(child: Text(business.name, style: const TextStyle(fontWeight: FontWeight.w600))),
            StatusChip(active: business.isActive),
          ],
        ),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('${business.code} · Owner: $owner · ${business.staffCount} users'),
              const SizedBox(height: 4),
              Text(
                'Net ${formatAmount(totals.netAmount)} · ${totals.bills} bills'
                '${totals.lastSaleAt == null ? '' : ' · last sale ${formatDate(totals.lastSaleAt!)}'}',
                style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w500),
              ),
            ],
          ),
        ),
        trailing: const Icon(Icons.chevron_right),
      ),
    );
  }
}
