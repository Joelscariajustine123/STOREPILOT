import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import '../../app/pos_providers.dart';
import '../common/filter_menu.dart';
import '../products/products_providers.dart';
import '../../data/local/pos_database.dart';
import '../../domain/sale_draft.dart';
import '../../domain/cart.dart';
import 'billing_controller.dart';
import 'payment_dialog.dart';

/// Desktop billing: scan or search products, adjust the cart, then take payment.
class BillingScreen extends ConsumerStatefulWidget {
  const BillingScreen({super.key});

  @override
  ConsumerState<BillingScreen> createState() => _BillingScreenState();
}

class _BillingScreenState extends ConsumerState<BillingScreen> {
  final TextEditingController _barcode = TextEditingController();
  final TextEditingController _search = TextEditingController();
  List<Product> _results = const [];
  String? _category;
  String? _brand;

  @override
  void dispose() {
    _barcode.dispose();
    _search.dispose();
    super.dispose();
  }

  Future<void> _onSearch(String text) => _runSearch(text);

  /// Searches by name or SKU, limited to the chosen category and brand.
  Future<void> _runSearch([String? text]) async {
    final query = (text ?? _search.text).trim();
    final hasFilter = _category != null || _brand != null;
    final found = query.isEmpty && !hasFilter
        ? const <Product>[]
        : await ref.read(productRepositoryProvider).search(query, categoryName: _category, brandName: _brand);
    if (mounted) setState(() => _results = found);
  }

  Future<void> _onBarcode(String code) async {
    final value = code.trim();
    if (value.isEmpty) return;
    await ref.read(billingControllerProvider.notifier).addByBarcode(value);
    _barcode.clear();
  }

  Future<void> _checkout() async {
    final grand = ref.read(billingControllerProvider).cart.totals.grandTotalPaise;
    final payments = await showDialog<List<PaymentDraft>>(
      context: context,
      builder: (_) => PaymentDialog(grandTotalPaise: grand),
    );
    if (payments == null || !mounted) return;
    final saved = await ref.read(billingControllerProvider.notifier).checkout(payments);
    if (!saved || !mounted) return;
    final bill = ref.read(billingControllerProvider).lastBillNumber;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Bill $bill saved')));
    _barcode.clear();
    _search.clear();
    setState(() => _results = const []);
  }

  @override
  Widget build(BuildContext context) {
    final billing = ref.watch(billingControllerProvider);
    final totals = billing.cart.totals;
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(
        title: const Text('New bill'),
        leading: IconButton(
          tooltip: 'Back',
          icon: const Icon(Icons.arrow_back),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            flex: 5,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  TextField(
                    key: const Key('barcodeField'),
                    controller: _barcode,
                    autofocus: true,
                    decoration: const InputDecoration(
                      labelText: 'Scan or type barcode',
                      prefixIcon: Icon(Icons.qr_code_scanner),
                    ),
                    onSubmitted: _onBarcode,
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    key: const Key('searchField'),
                    controller: _search,
                    decoration: const InputDecoration(labelText: 'Search by name or SKU', prefixIcon: Icon(Icons.search)),
                    onChanged: _onSearch,
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 12,
                    runSpacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      FilterMenu(
                        key: const Key('billingCategoryFilter'),
                        label: 'Category',
                        allLabel: 'All categories',
                        value: _category,
                        options: ref.watch(categoryOptionsProvider).value ?? const <String>[],
                        onChanged: (value) {
                          setState(() => _category = value);
                          _runSearch();
                        },
                      ),
                      FilterMenu(
                        key: const Key('billingBrandFilter'),
                        label: 'Brand',
                        allLabel: 'All brands',
                        value: _brand,
                        options: ref.watch(brandOptionsProvider).value ?? const <String>[],
                        onChanged: (value) {
                          setState(() => _brand = value);
                          _runSearch();
                        },
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Expanded(
                    child: ListView(
                      children: [
                        for (final product in _results)
                          ListTile(
                            key: Key('result-${product.id}'),
                            title: Text(product.name),
                            subtitle: Text('SKU ${product.sku}'),
                            trailing: Text(Money.paise(product.sellingPricePaise).display),
                            onTap: () => ref.read(billingControllerProvider.notifier).addProduct(product),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const VerticalDivider(width: 1),
          Expanded(
            flex: 4,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(
                    child: billing.cart.isEmpty
                        ? const Center(child: Text('No items yet'))
                        : ListView(
                            children: [for (final line in billing.cart.lines) _CartRow(line: line)],
                          ),
                  ),
                  if (billing.message != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(
                        billing.message!,
                        key: const Key('billingMessage'),
                        style: TextStyle(color: theme.colorScheme.error),
                      ),
                    ),
                  _TotalsCard(totals: totals),
                  const SizedBox(height: 12),
                  FilledButton(
                    key: const Key('checkout'),
                    onPressed: billing.cart.isEmpty || billing.busy ? null : _checkout,
                    child: Text(billing.busy ? 'Saving…' : 'Checkout (${Money.paise(totals.grandTotalPaise).display})'),
                  ),
                  TextButton(
                    onPressed: billing.cart.isEmpty ? null : () => ref.read(billingControllerProvider.notifier).clearCart(),
                    child: const Text('Clear bill'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CartRow extends ConsumerWidget {
  const _CartRow({required this.line});

  final CartLine line;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final controller = ref.read(billingControllerProvider.notifier);
    return Card(
      key: Key('line-${line.productId}'),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(line.productName, style: const TextStyle(fontWeight: FontWeight.w600))),
                Text(Money.paise(line.lineTotalPaise).display),
              ],
            ),
            Row(
              children: [
                IconButton(
                  tooltip: 'Decrease',
                  icon: const Icon(Icons.remove_circle_outline),
                  onPressed: () => controller.setQuantity(line.productId, line.quantityMilli - 1000),
                ),
                Text('Qty ${formatQuantity(line.quantityMilli)}'),
                IconButton(
                  tooltip: 'Increase',
                  icon: const Icon(Icons.add_circle_outline),
                  onPressed: () => controller.setQuantity(line.productId, line.quantityMilli + 1000),
                ),
                const Spacer(),
                Text(
                  line.discountPaise > 0 ? 'Disc. -${Money.paise(line.discountPaise).display}' : '',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                IconButton(
                  tooltip: 'Remove',
                  icon: const Icon(Icons.delete_outline),
                  onPressed: () => controller.removeLine(line.productId),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _TotalsCard extends StatelessWidget {
  const _TotalsCard({required this.totals});

  final BillTotals totals;

  @override
  Widget build(BuildContext context) {
    Widget row(String label, String value, {bool strong = false}) => Row(
          children: [
            Expanded(child: Text(label)),
            Text(value, style: strong ? const TextStyle(fontWeight: FontWeight.bold) : null),
          ],
        );
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            row('Subtotal', Money.paise(totals.subtotalPaise).display),
            row('Discount', '-${Money.paise(totals.discountPaise).display}'),
            row('GST included', Money.paise(totals.taxPaise).display),
            row('Round off', Money.paise(totals.roundOffPaise).display),
            const Divider(),
            row('Total', Money.paise(totals.grandTotalPaise).display, strong: true),
          ],
        ),
      ),
    );
  }
}
