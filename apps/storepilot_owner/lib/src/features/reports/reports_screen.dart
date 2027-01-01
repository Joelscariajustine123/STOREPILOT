import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../data/owner_reports.dart';
import '../../data/owner_reports_providers.dart';
import '../../data/report_period.dart';
import '../common/amount_text.dart';
import '../common/period_chips.dart';

/// Profit and loss and the GST summary for the selected period.
class ReportsScreen extends ConsumerStatefulWidget {
  const ReportsScreen({super.key});

  @override
  ConsumerState<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends ConsumerState<ReportsScreen> {
  ReportPeriod _period = ReportPeriod.thisMonth(DateTime.now());

  @override
  Widget build(BuildContext context) {
    final profit = ref.watch(profitProvider(_period));
    final gst = ref.watch(gstProvider(_period));
    return Scaffold(
      appBar: AppBar(title: const Text('Profit and GST')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          PeriodChips(selected: _period, onChanged: (p) => setState(() => _period = p)),
          const SizedBox(height: 8),
          Text(
            'Periods are UTC calendar days ($_period). Sales made late in the evening local time may fall on the next day.',
            key: const Key('periodNote'),
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 16),
          Text('Profit and loss', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          profit.when(
            loading: () => const LinearProgressIndicator(),
            error: (_, __) => const Text('Profit could not be loaded'),
            data: (result) => switch (result) {
              Ok(:final value) => _ProfitTable(pl: value),
              Err(:final failure) => Text(failure.message),
            },
          ),
          const SizedBox(height: 24),
          Text('GST summary', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          gst.when(
            loading: () => const LinearProgressIndicator(),
            error: (_, __) => const Text('GST could not be loaded'),
            data: (result) => switch (result) {
              Ok(:final value) => _GstTable(report: value),
              Err(:final failure) => Text(failure.message),
            },
          ),
        ],
      ),
    );
  }
}

class _ProfitTable extends StatelessWidget {
  const _ProfitTable({required this.pl});

  final ProfitLoss pl;

  @override
  Widget build(BuildContext context) {
    return Column(
      key: const Key('profitTable'),
      children: [
        _line('Net sales (excluding GST, after refunds)', pl.netSales),
        _line('Cost of goods (estimated)', '-${pl.costOfGoods}'),
        _line('Gross profit', pl.grossProfit, bold: true),
        _line('Expenses', '-${pl.expenses}'),
        _line('Net profit (estimate)', pl.netProfit, bold: true),
      ],
    );
  }

  Widget _line(String label, String amount, {bool bold = false}) {
    final style = bold ? const TextStyle(fontWeight: FontWeight.w700) : null;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          Expanded(child: Text(label, style: style)),
          Text(formatAmount(amount), style: style),
        ],
      ),
    );
  }
}

class _GstTable extends StatelessWidget {
  const _GstTable({required this.report});

  final GstReport report;

  @override
  Widget build(BuildContext context) {
    if (report.rows.isEmpty) return const Text('No GST activity in this period');
    return Column(
      key: const Key('gstTable'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final row in report.rows)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            title: Text('GST ${row.rate}%'),
            subtitle: Text('Output ${formatAmount(row.outputTax)} · input ${formatAmount(row.inputTax)}'),
            trailing: Text(formatAmount(row.netTax)),
          ),
        const Divider(),
        ListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Net GST payable', style: TextStyle(fontWeight: FontWeight.w700)),
          trailing: Text(formatAmount(report.netPayable), style: const TextStyle(fontWeight: FontWeight.w700)),
        ),
      ],
    );
  }
}
