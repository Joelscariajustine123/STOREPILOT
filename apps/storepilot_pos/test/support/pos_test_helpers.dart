import 'package:storepilot_core/storepilot_core.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';
import 'package:storepilot_pos/src/data/repositories/product_repository.dart';

const String branchId = 'branch-main';
const String cashierId = 'user-cashier';
const String soapId = 'prod-soap';
const String riceId = 'prod-rice';

/// A fresh in-memory database seeded with two products and stock.
Future<PosDatabase> seededDatabase() async {
  final db = PosDatabase.inMemory();
  await ProductRepository(db, clock: () => DateTime.utc(2026, 1, 1)).upsertCatalogue([
    const CatalogueProduct(
      id: soapId,
      sku: 'SOAP-100',
      name: 'Neem Soap 100g',
      categoryName: 'Personal care',
      brandName: 'Neem Care',
      gstRateBasisPoints: 1800,
      mrpPaise: 4500,
      sellingPricePaise: 4000,
      barcodes: ['8901234500012'],
      stockMilli: 20000,
    ),
    const CatalogueProduct(
      id: riceId,
      sku: 'RICE-5KG',
      name: 'Basmati Rice 5kg',
      categoryName: 'Grocery',
      brandName: 'Daawat',
      gstRateBasisPoints: 500,
      mrpPaise: 60000,
      sellingPricePaise: 55000,
      unit: 'KG',
      barcodes: ['8901234500029'],
      stockMilli: 10000,
    ),
  ]);
  return db;
}

Money money(String amount) => Money.parse(amount);
