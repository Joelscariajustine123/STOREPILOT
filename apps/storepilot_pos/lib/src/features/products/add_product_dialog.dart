import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../app/sync_providers.dart';
import '../../domain/enums.dart';
import '../../domain/quantity.dart';
import 'products_providers.dart';

const List<String> _unitOptions = ['PCS', 'KG', 'G', 'L', 'ML'];
const List<String> _gstOptions = ['0', '5', '12', '18', '28'];
final RegExp _moneyPattern = RegExp(r'^\d{1,10}(\.\d{1,2})?$');

/// Amount in paise for a validated money string such as "12.5" or "40.00".
int _paise(String value) {
  final parts = value.split('.');
  final fraction = parts.length > 1 ? parts[1].padRight(2, '0') : '00';
  return int.parse(parts[0]) * 100 + int.parse(fraction);
}

/// Creates a product on the server, pulls it to this till, and records any opening stock.
/// Needs a connection: the server assigns the product, and sales are checked against it.
class AddProductDialog extends ConsumerStatefulWidget {
  const AddProductDialog({super.key});

  @override
  ConsumerState<AddProductDialog> createState() => _AddProductDialogState();
}

class _AddProductDialogState extends ConsumerState<AddProductDialog> {
  final _form = GlobalKey<FormState>();
  final _sku = TextEditingController();
  final _name = TextEditingController();
  final _barcode = TextEditingController();
  final _hsn = TextEditingController();
  final _mrp = TextEditingController();
  final _price = TextEditingController();
  final _opening = TextEditingController();
  String _unit = 'PCS';
  String _gst = '0';
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final controller in [_sku, _name, _barcode, _hsn, _mrp, _price, _opening]) {
      controller.dispose();
    }
    super.dispose();
  }

  String? _requiredText(String? value, String message) =>
      (value == null || value.trim().isEmpty) ? message : null;

  String? _moneyField(String? value) {
    final text = value?.trim() ?? '';
    if (!_moneyPattern.hasMatch(text)) return 'Enter an amount such as 45 or 45.50';
    return null;
  }

  String? _sellingPriceField(String? value) {
    final error = _moneyField(value);
    if (error != null) return error;
    // An invalid MRP is reported on its own field; only compare when both amounts are valid.
    if (_moneyField(_mrp.text) != null) return null;
    if (_paise(value!.trim()) > _paise(_mrp.text.trim())) return 'Selling price cannot exceed MRP';
    return null;
  }

  void _fail(String message) => setState(() {
        _saving = false;
        _error = message;
      });

  Future<void> _save() async {
    if (!(_form.currentState?.validate() ?? false)) return;
    final openingText = _opening.text.trim();
    final openingMilli = openingText.isEmpty ? 0 : parseQuantityMilli(openingText);
    if (openingMilli == null || openingMilli < 0) {
      setState(() => _error = 'Enter opening stock such as 12 or 2.5');
      return;
    }
    final name = _name.text.trim();
    final barcode = _barcode.text.trim();
    final hsn = _hsn.text.trim();
    setState(() {
      _saving = true;
      _error = null;
    });

    final created = await ref.read(apiClientProvider).send('POST', '${ApiEndpoints.version}/products', body: {
      'sku': _sku.text.trim(),
      'name': name,
      'gstRate': _gst,
      'mrp': _mrp.text.trim(),
      'sellingPrice': _price.text.trim(),
      'unit': _unit,
      if (barcode.isNotEmpty) 'barcodes': [barcode],
      if (hsn.isNotEmpty) 'hsnCode': hsn,
    });
    if (!mounted) return;
    final String productId;
    switch (created) {
      case Err(:final failure):
        _fail(failure.message);
        return;
      case Ok(:final value):
        final product = (value! as Map<String, dynamic>)['product'] as Map<String, dynamic>;
        productId = product['id'] as String;
    }

    // Pull the new product into this till so it can be sold and stocked.
    await ref.read(syncServiceProvider).syncOnce();
    var message = 'Added $name';
    if (openingMilli > 0) {
      final stock = await ref.read(stockRepositoryProvider).adjust(
            productId: productId,
            type: StockAdjustmentType.opening,
            deltaMilli: openingMilli,
            note: 'Opening stock',
          );
      message = switch (stock) {
        Ok(:final value) => '$message with ${formatQuantity(value)} in stock',
        Err() => '$message. Opening stock was not recorded; add it from Products and stock',
      };
    }
    if (!mounted) return;
    Navigator.of(context).pop(message);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Add item'),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Form(
            key: _form,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  key: const Key('newSku'),
                  controller: _sku,
                  decoration: const InputDecoration(labelText: 'SKU'),
                  validator: (value) => _requiredText(value, 'Enter a SKU'),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const Key('newName'),
                  controller: _name,
                  decoration: const InputDecoration(labelText: 'Product name'),
                  validator: (value) => _requiredText(value, 'Enter a product name'),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const Key('newBarcode'),
                  controller: _barcode,
                  decoration: const InputDecoration(labelText: 'Barcode (optional)'),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: TextFormField(
                        key: const Key('newMrp'),
                        controller: _mrp,
                        keyboardType: const TextInputType.numberWithOptions(decimal: true),
                        decoration: const InputDecoration(labelText: 'MRP (₹)'),
                        validator: _moneyField,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: TextFormField(
                        key: const Key('newPrice'),
                        controller: _price,
                        keyboardType: const TextInputType.numberWithOptions(decimal: true),
                        decoration: const InputDecoration(labelText: 'Selling price (₹)'),
                        validator: _sellingPriceField,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        key: const Key('newGst'),
                        initialValue: _gst,
                        decoration: const InputDecoration(labelText: 'GST %'),
                        items: [for (final rate in _gstOptions) DropdownMenuItem(value: rate, child: Text('$rate%'))],
                        onChanged: (value) => setState(() => _gst = value ?? _gst),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        key: const Key('newUnit'),
                        initialValue: _unit,
                        decoration: const InputDecoration(labelText: 'Unit'),
                        items: [for (final unit in _unitOptions) DropdownMenuItem(value: unit, child: Text(unit))],
                        onChanged: (value) => setState(() => _unit = value ?? _unit),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _hsn,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'HSN code (optional)'),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const Key('newOpening'),
                  controller: _opening,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'Opening stock (optional)'),
                ),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(_error!, key: const Key('addProductError'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
                  ),
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: _saving ? null : () => Navigator.of(context).pop(), child: const Text('Cancel')),
        FilledButton(
          key: const Key('saveProduct'),
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'Saving…' : 'Save product'),
        ),
      ],
    );
  }
}
