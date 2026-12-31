import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../data/owner_reports.dart';
import '../../data/owner_reports_providers.dart';
import '../../data/report_period.dart';
import '../common/amount_text.dart';
import '../common/period_chips.dart';

/// Completed sales for each day of the period, with refunds netted.
class SalesScreen extends ConsumerStatefulWidget {
  const SalesScreen({super.key});

  @override
  ConsumerState<SalesScreen> createState() => _SalesScreenState();
}

class _SalesScreenState extends ConsumerState<SalesScreen> {
  ReportPeriod _period = ReportPeriod.thisMonth(DateTime.now());

  @override
  Widget build(BuildContext context) {
    final sales = ref.watch(salesProvider(_period));
    return Scaffold(
      appBar: AppBar(title: const Text('Sales by day')),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            PeriodChips(selected: _period, onChanged: (p) => setState(() => _period = p)),
            const SizedBox(height: 12),
            Expanded(
              child: sales.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (_, __) => const Center(child: Text('Sales could not be loaded')),
                data: (result) => switch (result) {
                  Err(:final failure) => Center(child: Text(failure.message)),
                  Ok(:final value) => _SalesList(report: value),
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SalesList extends StatelessWidget {
  const _SalesList({required this.report});

  final SalesReport report;

  @override
  Widget build(BuildContext context) {
    if (report.days.isEmpty) return const Center(child: Text('No sales in this period'));
    return ListView(
      children: [
        ListTile(
          key: const Key('salesTotals'),
          title: const Text('Total', style: TextStyle(fontWeight: FontWeight.w700)),
          subtitle: Text('${report.bills} bills · net ${formatAmount(report.net)}'),
          trailing: Text(formatAmount(report.grandTotal), style: const TextStyle(fontWeight: FontWeight.w700)),
        ),
        const Divider(),
        for (final day in report.days)
          ListTile(
            key: Key('day-${day.day}'),
            title: Text(day.day),
            subtitle: Text(
              '${day.bills} bills${day.refunds == '0.00' ? '' : ' · refunds ${formatAmount(day.refunds)}'}',
            ),
            trailing: Text(formatAmount(day.net)),
          ),
      ],
    );
  }
}
