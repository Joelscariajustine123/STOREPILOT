import 'package:drift/drift.dart';
import '../pos_database.dart';
import '../tables.dart';

part 'sales_dao.g.dart';

@DriftAccessor(tables: [Sales, SaleItems, SalePayments])
class SalesDao extends DatabaseAccessor<PosDatabase> with _$SalesDaoMixin {
  SalesDao(super.db);

  Future<Sale?> findById(String id) => (select(sales)..where((s) => s.id.equals(id))).getSingleOrNull();

  Future<List<SaleItem>> itemsOf(String saleId) =>
      (select(saleItems)..where((i) => i.saleId.equals(saleId))).get();

  Future<List<SalePayment>> paymentsOf(String saleId) =>
      (select(salePayments)..where((p) => p.saleId.equals(saleId))).get();

  Stream<List<Sale>> watchRecent({int limit = 20}) => (select(sales)
        ..orderBy([(s) => OrderingTerm.desc(s.createdAt)])
        ..limit(limit))
      .watch();
}
