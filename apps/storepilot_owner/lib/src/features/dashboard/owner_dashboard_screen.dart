import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../data/owner_reports.dart';
import '../../data/owner_reports_providers.dart';
import '../../data/report_period.dart';
import '../common/amount_text.dart';
import '../common/period_chips.dart';

/// Owner overview. Each card loads on its own, so one failing report does not hide the others.
class OwnerDashboardScreen extends ConsumerStatefulWidget {
  const OwnerDashboardScreen({super.key});

  @override
  ConsumerState<OwnerDashboardScreen> createState() => _OwnerDashboardScreenState();
}

class _OwnerDashboardScreenState extends ConsumerState<OwnerDashboardScreen> {
  ReportPeriod _period = ReportPeriod.thisMonth(DateTime.now());

  void _refresh() {
    ref.invalidate(salesProvider(_period));
    ref.invalidate(profitProvider(_period));
    ref.invalidate(stockValueProvider);
    ref.invalidate(receivablesProvider);
    ref.invalidate(payablesProvider);
  }

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionControllerProvider);
    final user = session is SessionSignedIn ? session.user : null;
    final sales = ref.watch(salesProvider(_period));
    final profit = ref.watch(profitProvider(_period));
    final stock = ref.watch(stockValueProvider);
    final receivables = ref.watch(receivablesProvider);
    final payables = ref.watch(payablesProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('StorePilot Owner'),
        actions: [
          IconButton(tooltip: 'Refresh', icon: const Icon(Icons.refresh), onPressed: _refresh),
          IconButton(
            key: const Key('openProfile'),
            tooltip: 'My profile',
            icon: const Icon(Icons.account_circle_outlined),
            onPressed: () => context.push('/profile'),
          ),
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(sessionControllerProvider.notifier).logout(),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (user != null) ...[
            Text(
              'Welcome, ${user.name}',
              key: const Key('welcome'),
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 4),
            Text(
              'Here is how your business is doing',
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
            ),
          ],
          const SizedBox(height: 16),
          PeriodChips(selected: _period, onChanged: (p) => setState(() => _period = p)),
          const SizedBox(height: 16),
          _card(
            'card-sales',
            'Sales',
            sales,
            (SalesReport s) => Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(formatAmount(s.grandTotal), style: _big(context)),
                Text('${s.bills} bills · net after refunds ${formatAmount(s.net)}'),
              ],
            ),
          ),
          _card(
            'card-profit',
            'Net profit (estimate)',
            profit,
            (ProfitLoss p) => Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(formatAmount(p.netProfit), style: _big(context)),
                Text('Expenses ${formatAmount(p.expenses)} · cost of goods is estimated'),
              ],
            ),
          ),
          if (user?.can(Permissions.inventoryRead) ?? false)
          _card(
            'card-stock',
            'Stock value',
            stock,
            (StockValue s) => Text(formatAmount(s.totalValue), style: _big(context)),
          ),
          if (user?.can(Permissions.customerWrite) ?? false)
          _card(
            'card-receivables',
            'Customers owe you',
            receivables,
            (OutstandingTotal t) => Text('${formatAmount(t.total)} from ${t.parties} customers'),
          ),
          if (user?.can(Permissions.supplierWrite) ?? false)
          _card(
            'card-payables',
            'You owe suppliers',
            payables,
            (OutstandingTotal t) => Text('${formatAmount(t.total)} to ${t.parties} suppliers'),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 12,
            children: [
              OutlinedButton.icon(
                key: const Key('openSales'),
                onPressed: () => context.push('/sales'),
                icon: const Icon(Icons.bar_chart),
                label: const Text('Sales by day'),
              ),
              OutlinedButton.icon(
                key: const Key('openReports'),
                onPressed: () => context.push('/reports'),
                icon: const Icon(Icons.receipt_long),
                label: const Text('Profit and GST'),
              ),
            ],
          ),
        ],
      ),
    );
  }

  TextStyle? _big(BuildContext context) => Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700);

  /// One card: loading, failure, or the rendered value. Forbidden shows a short note instead of an error.
  Widget _card<T>(String key, String title, AsyncValue<Result<T>> async, Widget Function(T value) render) {
    final theme = Theme.of(context);
    return Card(
      key: Key(key),
      margin: const EdgeInsets.only(bottom: 12),
      elevation: 0,
      color: theme.colorScheme.surfaceContainerHighest,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.onSurfaceVariant),
            ),
            const SizedBox(height: 10),
            async.when(
              loading: () => const LinearProgressIndicator(),
              error: (_, __) => const Text('Could not load this figure'),
              data: (result) => switch (result) {
                Ok(:final value) => render(value),
                Err(:final failure) when failure is ForbiddenFailure =>
                  const Text('Not available for your account'),
                Err(:final failure) => Text(failure.message),
              },
            ),
          ],
        ),
      ),
    );
  }
}
