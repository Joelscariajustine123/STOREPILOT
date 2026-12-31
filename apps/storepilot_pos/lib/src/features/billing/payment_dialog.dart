import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../domain/enums.dart';
import '../../domain/sale_draft.dart';

/// Collects one or more payments for a bill. Non-cash payments may not exceed the balance;
/// change can only be given back from cash.
class PaymentDialog extends StatefulWidget {
  const PaymentDialog({super.key, required this.grandTotalPaise});

  final int grandTotalPaise;

  @override
  State<PaymentDialog> createState() => _PaymentDialogState();
}

class _PaymentDialogState extends State<PaymentDialog> {
  final List<PaymentDraft> _payments = [];
  final TextEditingController _amount = TextEditingController();
  PaymentMethod _method = PaymentMethod.cash;
  String? _error;

  @override
  void initState() {
    super.initState();
    _prefillBalance();
  }

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  int get _tendered => _payments.fold(0, (sum, p) => sum + p.amountPaise);
  int get _cashTendered =>
      _payments.where((p) => p.method == PaymentMethod.cash).fold(0, (sum, p) => sum + p.amountPaise);
  int get _balance => widget.grandTotalPaise - _tendered;
  int get _change => _balance < 0 ? -_balance : 0;
  bool get _changeCoveredByCash => _change <= _cashTendered;
  bool get _canComplete => _payments.isNotEmpty && _balance <= 0 && _changeCoveredByCash;

  void _prefillBalance() {
    _amount.text = _balance > 0 ? Money.paise(_balance).toDecimalString() : '';
  }

  void _addPayment() {
    final int paise;
    try {
      paise = Money.parse(_amount.text).paise;
    } on FormatException {
      setState(() => _error = 'Enter an amount such as 250.00');
      return;
    }
    if (paise <= 0) {
      setState(() => _error = 'The amount must be more than zero');
      return;
    }
    if (_method != PaymentMethod.cash && paise > _balance) {
      setState(() => _error = 'Card and UPI payments cannot exceed the balance due');
      return;
    }
    setState(() {
      _payments.add(PaymentDraft(method: _method, amountPaise: paise));
      _error = null;
      _prefillBalance();
    });
  }

  void _removePayment(int index) {
    setState(() {
      _payments.removeAt(index);
      _error = null;
      _prefillBalance();
    });
  }

  @override
  Widget build(BuildContext context) {
    final errorColor = Theme.of(context).colorScheme.error;
    return AlertDialog(
      title: Text('Payment — total ${Money.paise(widget.grandTotalPaise).display}'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var i = 0; i < _payments.length; i++)
              ListTile(
                dense: true,
                title: Text(_payments[i].method.name.toUpperCase()),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(Money.paise(_payments[i].amountPaise).display),
                    IconButton(
                      tooltip: 'Remove payment',
                      icon: const Icon(Icons.close),
                      onPressed: () => _removePayment(i),
                    ),
                  ],
                ),
              ),
            const SizedBox(height: 8),
            Row(
              children: [
                DropdownButton<PaymentMethod>(
                  key: const Key('paymentMethod'),
                  value: _method,
                  items: [
                    for (final method in PaymentMethod.values)
                      DropdownMenuItem(value: method, child: Text(method.name.toUpperCase())),
                  ],
                  onChanged: (value) => setState(() => _method = value ?? _method),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    key: const Key('paymentAmount'),
                    controller: _amount,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Amount (₹)'),
                    onSubmitted: (_) => _addPayment(),
                  ),
                ),
                IconButton(
                  key: const Key('addPayment'),
                  tooltip: 'Add payment',
                  icon: const Icon(Icons.add),
                  onPressed: _addPayment,
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text(
              _balance > 0
                  ? 'Balance due: ${Money.paise(_balance).display}'
                  : 'Change: ${Money.paise(_change).display}',
              key: const Key('balance'),
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (_change > 0 && !_changeCoveredByCash)
              Text('Change can only be given back in cash.', style: TextStyle(color: errorColor)),
            if (_error != null) Text(_error!, key: const Key('paymentError'), style: TextStyle(color: errorColor)),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
        FilledButton(
          key: const Key('completePayment'),
          onPressed: _canComplete ? () => Navigator.of(context).pop(List<PaymentDraft>.of(_payments)) : null,
          child: const Text('Complete sale'),
        ),
      ],
    );
  }
}
