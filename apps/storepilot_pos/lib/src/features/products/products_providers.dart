import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/pos_providers.dart';
import '../../data/repositories/stock_repository.dart';

final Provider<StockRepository> stockRepositoryProvider =
    Provider<StockRepository>((ref) => StockRepository(
          ref.watch(posDatabaseProvider),
          branchId: ref.watch(terminalConfigProvider).branchId,
        ));

/// Stock list keyed by a record of the search text and low-stock filter.
final stockListProvider = StreamProvider.autoDispose.family<List<ProductStock>, ({String query, bool lowOnly})>(
  (ref, filter) => ref.watch(stockRepositoryProvider).watchStock(query: filter.query, lowStockOnly: filter.lowOnly),
);
