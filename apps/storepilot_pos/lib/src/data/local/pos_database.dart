import 'dart:io';
import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import '../../domain/enums.dart';
import 'daos/outbox_dao.dart';
import 'daos/product_dao.dart';
import 'daos/sales_dao.dart';
import 'tables.dart';

part 'pos_database.g.dart';

/// Offline store for the POS. Every bill is written here first; the outbox
/// then delivers it to the server once a connection is available.
@DriftDatabase(
  tables: [Products, ProductBarcodes, StockLevels, Customers, Sales, SaleItems, SalePayments, OutboxEntries, SyncLogs, BillCounters, SyncStates],
  daos: [ProductDao, OutboxDao, SalesDao],
)
class PosDatabase extends _$PosDatabase {
  PosDatabase(super.executor);

  /// Opens the on-disk database in the application support directory.
  factory PosDatabase.onDisk() => PosDatabase(LazyDatabase(() async {
        final dir = await getApplicationSupportDirectory();
        return NativeDatabase.createInBackground(File(p.join(dir.path, 'storepilot_pos.sqlite')));
      }));

  /// In-memory database for tests.
  factory PosDatabase.inMemory() => PosDatabase(NativeDatabase.memory());

  @override
  int get schemaVersion => 4;

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) => m.createAll(),
        onUpgrade: (m, from, to) async {
          if (from < 2) {
            await m.createTable(billCounters);
          }
          if (from < 3) {
            await m.createTable(syncStates);
          }
          if (from < 4) {
            await m.addColumn(products, products.brandName);
          }
        },
        beforeOpen: (details) async {
          await customStatement('PRAGMA foreign_keys = ON');
        },
      );
}
