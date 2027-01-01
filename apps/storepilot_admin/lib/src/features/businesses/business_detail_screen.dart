import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../data/admin_models.dart';
import '../../data/admin_providers.dart';
import '../common.dart';

class BusinessDetailScreen extends ConsumerWidget {
  const BusinessDetailScreen({super.key, required this.businessId});

  final String businessId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(businessDetailProvider(businessId));
    return Scaffold(
      appBar: AppBar(title: const Text('Business')),
      body: detail.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, __) => ErrorPanel(
          message: 'This business could not be loaded.',
          onRetry: () => ref.invalidate(businessDetailProvider(businessId)),
        ),
        data: (result) => switch (result) {
          Err(:final failure) => ErrorPanel(
              message: failure.message,
              onRetry: () => ref.invalidate(businessDetailProvider(businessId)),
            ),
          Ok(:final value) => _Detail(business: value),
        },
      ),
    );
  }
}

class _Detail extends ConsumerStatefulWidget {
  const _Detail({required this.business});

  final AdminBusiness business;

  @override
  ConsumerState<_Detail> createState() => _DetailState();
}

class _DetailState extends ConsumerState<_Detail> {
  bool _busy = false;

  Future<void> _toggle() async {
    final business = widget.business;
    final suspend = business.isActive;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(suspend ? 'Remove ${business.name} from service?' : 'Restore ${business.name}?'),
        content: Text(
          suspend
              ? 'Owners and POS users will be signed out and cannot sign in until the business is restored. '
                  'All sales and records are kept.'
              : 'Owners and POS users can sign in again.',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('Cancel')),
          FilledButton(
            style: suspend ? FilledButton.styleFrom(backgroundColor: StorePilotColors.danger) : null,
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(suspend ? 'Remove from service' : 'Restore access'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _busy = true);
    final result = await ref
        .read(adminApiProvider)
        .setStatus(business.id, suspend ? BusinessStatus.suspended : BusinessStatus.active);
    if (!mounted) return;
    setState(() => _busy = false);
    switch (result) {
      case Ok():
        ref
          ..invalidate(businessDetailProvider(business.id))
          ..invalidate(businessesProvider);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(suspend ? '${business.name} removed from service' : '${business.name} restored')),
        );
      case Err(:final failure):
        handleFailure(ref, failure);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(failure.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final business = widget.business;
    final theme = Theme.of(context);
    final totals = business.totals;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(child: Text(business.name, style: theme.textTheme.headlineSmall)),
                    StatusChip(active: business.isActive),
                  ],
                ),
                const SizedBox(height: 4),
                Text('Code ${business.code} · Added ${formatDate(business.createdAt)}'),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text('Transactions', style: theme.textTheme.titleMedium),
        const SizedBox(height: 8),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                _Line(label: 'Bills', value: '${totals.bills}'),
                _Line(label: 'Gross sales', value: formatAmount(totals.grossAmount)),
                _Line(label: 'Refunds', value: '-${formatAmount(totals.refundAmount)}'),
                const Divider(),
                _Line(label: 'Net sales', value: formatAmount(totals.netAmount), bold: true),
                _Line(
                  label: 'Last sale',
                  value: totals.lastSaleAt == null ? 'None yet' : formatDate(totals.lastSaleAt!),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text('Owners and users', style: theme.textTheme.titleMedium),
        const SizedBox(height: 8),
        Card(
          child: Column(
            children: [
              if (business.owners.isEmpty)
                const ListTile(title: Text('No owner account')),
              for (final owner in business.owners)
                ListTile(
                  leading: const Icon(Icons.person_outline),
                  title: Text(owner.name),
                  subtitle: Text(owner.email),
                  trailing: Text(owner.isActive ? 'Active' : 'Disabled'),
                ),
              ListTile(
                leading: const Icon(Icons.point_of_sale_outlined),
                title: const Text('POS and staff users'),
                trailing: Text('${business.staffCount}'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 24),
        FilledButton.icon(
          style: business.isActive ? FilledButton.styleFrom(backgroundColor: StorePilotColors.danger) : null,
          onPressed: _busy ? null : _toggle,
          icon: _busy
              ? const SizedBox(height: 16, width: 16, child: CircularProgressIndicator(strokeWidth: 2))
              : Icon(business.isActive ? Icons.block : Icons.restore),
          label: Text(business.isActive ? 'Remove from service' : 'Restore access'),
        ),
      ],
    );
  }
}

class _Line extends StatelessWidget {
  const _Line({required this.label, required this.value, this.bold = false});

  final String label;
  final String value;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final style = bold ? const TextStyle(fontWeight: FontWeight.w700) : null;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          Expanded(child: Text(label, style: style)),
          Text(value, style: style),
        ],
      ),
    );
  }
}
