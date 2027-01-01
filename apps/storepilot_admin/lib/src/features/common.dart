import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../data/admin_providers.dart';

const List<String> _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/// "12 Mar 2027" in local time.
String formatDate(DateTime value) {
  final local = value.toLocal();
  return '${local.day} ${_months[local.month - 1]} ${local.year}';
}

/// Shows a failure. An expired or rejected operator session signs the operator out.
void handleFailure(WidgetRef ref, Failure failure) {
  if (failure is UnauthorizedFailure) ref.read(adminSessionProvider.notifier).end();
}

/// Error panel with retry. Keeps the operator's place instead of showing a blank screen.
class ErrorPanel extends StatelessWidget {
  const ErrorPanel({super.key, required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.cloud_off_outlined, size: 48, color: Theme.of(context).colorScheme.error),
            const SizedBox(height: 12),
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: 12),
            OutlinedButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh), label: const Text('Try again')),
          ],
        ),
      ),
    );
  }
}

/// Coloured pill showing a business's status.
class StatusChip extends StatelessWidget {
  const StatusChip({super.key, required this.active});

  final bool active;

  @override
  Widget build(BuildContext context) {
    final color = active ? StorePilotColors.success : StorePilotColors.danger;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(999)),
      child: Text(
        active ? 'Active' : 'Suspended',
        style: TextStyle(color: color, fontWeight: FontWeight.w600, fontSize: 12),
      ),
    );
  }
}

/// Formats an API decimal string (e.g. "1250.00") with the rupee sign and Indian grouping.
String formatAmount(String decimal) => Money.parse(decimal).display;
