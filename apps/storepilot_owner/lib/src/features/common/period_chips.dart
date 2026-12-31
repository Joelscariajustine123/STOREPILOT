import 'package:material_ui/material_ui.dart';
import '../../data/report_period.dart';

/// Switches between today and the current month. Pass the current selection and the change callback.
class PeriodChips extends StatelessWidget {
  const PeriodChips({super.key, required this.selected, required this.onChanged});

  final ReportPeriod selected;
  final ValueChanged<ReportPeriod> onChanged;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final today = ReportPeriod.today(now);
    final month = ReportPeriod.thisMonth(now);
    return Wrap(
      spacing: 8,
      children: [
        ChoiceChip(
          key: const Key('periodToday'),
          label: const Text('Today'),
          selected: selected == today,
          onSelected: (_) => onChanged(today),
        ),
        ChoiceChip(
          key: const Key('periodMonth'),
          label: const Text('This month'),
          selected: selected == month,
          onSelected: (_) => onChanged(month),
        ),
      ],
    );
  }
}
