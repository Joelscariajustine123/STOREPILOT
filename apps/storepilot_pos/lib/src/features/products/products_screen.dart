import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../data/repositories/stock_repository.dart';
import '../../domain/enums.dart';
import '../../domain/quantity.dart';
import 'add_product_dialog.dart';
import '../common/filter_menu.dart';
import 'products_providers.dart';

/// Stock on hand for this till, with a low-stock filter and manual adjustments.
class ProductsScreen extends ConsumerStatefulWidget {
  const ProductsScreen({super.key});

  @override
  ConsumerState<ProductsScreen> createState() => _ProductsScreenState();
}

class _ProductsScreenState extends ConsumerState<ProductsScreen> {
  final TextEditingController _search = TextEditingController();
  String _query = '';
  bool _lowOnly = false;
  String? _category;
  String? _brand;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionControllerProvider);
    final canAdjust = session is SessionSignedIn && session.user.can(Permissions.inventoryAdjust);
    final canCreate = session is SessionSignedIn && session.user.can(Permissions.productWrite);
    final stock = ref.watch(stockListProvider((query: _query, lowOnly: _lowOnly, category: _category, brand: _brand)));
    final categories = ref.watch(categoryOptionsProvider).value ?? const <String>[];
    final brands = ref.watch(brandOptionsProvider).value ?? const <String>[];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Products and stock'),
        leading: IconButton(
          tooltip: 'Back',
          icon: const Icon(Icons.arrow_back),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      floatingActionButton: canCreate
          ? FloatingActionButton.extended(
              key: const Key('addProduct'),
              onPressed: _addProduct,
              icon: const Icon(Icons.add),
              label: const Text('Add item'),
            )
          : null,
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    key: const Key('stockSearch'),
                    controller: _search,
                    decoration: const InputDecoration(labelText: 'Search by name or SKU', prefixIcon: Icon(Icons.search)),
                    onChanged: (value) => setState(() => _query = value),
                  ),
                ),
                const SizedBox(width: 12),
                FilterChip(
                  key: const Key('lowStockFilter'),
                  label: const Text('Low stock only'),
                  selected: _lowOnly,
                  onSelected: (value) => setState(() => _lowOnly = value),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 12,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                FilterMenu(
                  key: const Key('categoryFilter'),
                  label: 'Category',
                  allLabel: 'All categories',
                  value: _category,
                  options: categories,
                  onChanged: (value) => setState(() => _category = value),
                ),
                FilterMenu(
                  key: const Key('brandFilter'),
                  label: 'Brand',
                  allLabel: 'All brands',
                  value: _brand,
                  options: brands,
                  onChanged: (value) => setState(() => _brand = value),
                ),
                if (_category != null || _brand != null)
                  TextButton(
                    key: const Key('clearFilters'),
                    onPressed: () => setState(() {
                      _category = null;
                      _brand = null;
                    }),
                    child: const Text('Clear filters'),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            Expanded(
              child: stock.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (_, __) => const Center(child: Text('Stock could not be loaded')),
                data: (rows) {
                  if (rows.isEmpty) {
                    final filtering = _query.trim().isNotEmpty || _lowOnly || _category != null || _brand != null;
                    return Center(
                      key: const Key('stockEmpty'),
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(filtering ? Icons.search_off : Icons.inventory_2_outlined, size: 48),
                            const SizedBox(height: 12),
                            Text(
                              filtering ? 'No products match your search' : 'No products on this till yet',
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            const SizedBox(height: 6),
                            Text(
                              filtering
                                  ? 'Try a different name or SKU, or turn off "Low stock only".'
                                  : 'Tap Add item to create a product, or use Sync now on the home screen to load products from the server.',
                              textAlign: TextAlign.center,
                            ),
                          ],
                        ),
                      ),
                    );
                  }
                  return ListView(
                    children: [
                      for (final row in rows)
                        ListTile(
                          key: Key('stock-${row.productId}'),
                          leading: row.isLow
                              ? Icon(Icons.warning_amber, color: StorePilotColors.warning)
                              : const Icon(Icons.inventory_2_outlined),
                          title: Text(row.name),
                          subtitle: Text(
                            [
                              'SKU ${row.sku}',
                              if (row.categoryName != null) row.categoryName!,
                              if (row.brandName != null) row.brandName!,
                              if (row.isLow) 'at or below reorder level',
                            ].join(' · '),
                          ),
                          trailing: Text(
                            '${formatQuantity(row.quantityMilli)} ${row.unit}',
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          onTap: canAdjust ? () => _adjust(row) : null,
                        ),
                    ],
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _addProduct() async {
    final messenger = ScaffoldMessenger.of(context);
    final saved = await showDialog<String>(
      context: context,
      builder: (_) => const AddProductDialog(),
    );
    if (saved != null) messenger.showSnackBar(SnackBar(content: Text(saved)));
  }

  Future<void> _adjust(ProductStock row) async {
    final messenger = ScaffoldMessenger.of(context);
    final saved = await showDialog<String>(
      context: context,
      builder: (_) => _AdjustStockDialog(row: row),
    );
    if (saved != null) messenger.showSnackBar(SnackBar(content: Text(saved)));
  }
}

class _AdjustStockDialog extends ConsumerStatefulWidget {
  const _AdjustStockDialog({required this.row});

  final ProductStock row;

  @override
  ConsumerState<_AdjustStockDialog> createState() => _AdjustStockDialogState();
}

class _AdjustStockDialogState extends ConsumerState<_AdjustStockDialog> {
  final TextEditingController _quantity = TextEditingController();
  final TextEditingController _note = TextEditingController();
  final TextEditingController _reorder = TextEditingController();
  StockAdjustmentType _type = StockAdjustmentType.adjustment;
  String? _error;

  @override
  void initState() {
    super.initState();
    _reorder.text = formatQuantity(widget.row.reorderLevelMilli);
  }

  @override
  void dispose() {
    _quantity.dispose();
    _note.dispose();
    _reorder.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final milli = parseQuantityMilli(_quantity.text);
    if (milli == null) {
      setState(() => _error = 'Enter a quantity such as 2 or -0.5');
      return;
    }
    final repository = ref.read(stockRepositoryProvider);
    final result = await repository.adjust(
      productId: widget.row.productId,
      type: _type,
      deltaMilli: milli,
      note: _note.text.trim().isEmpty ? null : _note.text.trim(),
    );
    if (!mounted) return;
    switch (result) {
      case Ok(:final value):
        Navigator.of(context).pop('${widget.row.name}: stock now ${formatQuantity(value)} ${widget.row.unit}');
      case Err(:final failure):
        setState(() => _error = failure.message);
    }
  }

  Future<void> _saveReorder() async {
    final milli = parseQuantityMilli(_reorder.text);
    if (milli == null) {
      setState(() => _error = 'Enter a reorder level such as 5');
      return;
    }
    final result = await ref
        .read(stockRepositoryProvider)
        .setReorderLevel(productId: widget.row.productId, reorderLevelMilli: milli);
    if (!mounted) return;
    switch (result) {
      case Ok():
        Navigator.of(context).pop('Reorder level saved for ${widget.row.name}');
      case Err(:final failure):
        setState(() => _error = failure.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text('Adjust ${widget.row.name}'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('On hand: ${formatQuantity(widget.row.quantityMilli)} ${widget.row.unit}'),
            const SizedBox(height: 12),
            DropdownButtonFormField<StockAdjustmentType>(
              key: const Key('adjustType'),
              initialValue: _type,
              decoration: const InputDecoration(labelText: 'Reason'),
              items: [
                for (final type in StockAdjustmentType.values)
                  DropdownMenuItem(value: type, child: Text(type.name[0].toUpperCase() + type.name.substring(1))),
              ],
              onChanged: (value) => setState(() => _type = value ?? _type),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const Key('adjustQuantity'),
              controller: _quantity,
              keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
              decoration: InputDecoration(
                labelText: 'Quantity change (use - to reduce)',
                helperText: _type == StockAdjustmentType.damage ? 'Damage must be a negative number' : null,
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _note,
              decoration: const InputDecoration(labelText: 'Note (optional)'),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    key: const Key('reorderLevel'),
                    controller: _reorder,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Reorder level'),
                  ),
                ),
                TextButton(onPressed: _saveReorder, child: const Text('Save level')),
              ],
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(_error!, key: const Key('adjustError'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
        FilledButton(key: const Key('saveAdjustment'), onPressed: _save, child: const Text('Save adjustment')),
      ],
    );
  }
}
