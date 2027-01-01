import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/pos_providers.dart';
import '../../data/repositories/stock_repository.dart';

final Provider<StockRepository> stockRepositoryProvider =
    Provider<StockRepository>((ref) => StockRepository(
          ref.watch(posDatabaseProvider),
          branchId: ref.watch(terminalConfigProvider).branchId,
        ));

/// Filter values for the stock list. A null category or brand means "all".
typedef StockFilter = ({String query, bool lowOnly, String? category, String? brand});

/// Stock list for the search text, low-stock switch, category and brand.
final stockListProvider = StreamProvider.autoDispose.family<List<ProductStock>, StockFilter>(
  (ref, filter) => ref.watch(stockRepositoryProvider).watchStock(
        query: filter.query,
        lowStockOnly: filter.lowOnly,
        categoryName: filter.category,
        brandName: filter.brand,
      ),
);

/// Category names on this till, for the filter menu.
final categoryOptionsProvider = FutureProvider.autoDispose<List<String>>(
  (ref) => ref.watch(productRepositoryProvider).categoryNames(),
);

/// Brand names on this till, for the filter menu.
final brandOptionsProvider = FutureProvider.autoDispose<List<String>>(
  (ref) => ref.watch(productRepositoryProvider).brandNames(),
);
