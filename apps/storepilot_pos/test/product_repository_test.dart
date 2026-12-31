import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';
import 'package:storepilot_pos/src/data/repositories/product_repository.dart';
import 'support/pos_test_helpers.dart';

void main() {
  late PosDatabase db;
  late ProductRepository products;

  setUp(() async {
    db = await seededDatabase();
    products = ProductRepository(db);
  });

  tearDown(() => db.close());

  test('scanning a known barcode returns the product, unknown codes return null', () async {
    expect((await products.findByBarcode('8901234500012'))?.name, 'Neem Soap 100g');
    expect(await products.findByBarcode('0000000000000'), isNull);
  });

  test('search matches name or SKU case-insensitively', () async {
    expect((await products.search('neem')).map((p) => p.id), [soapId]);
    expect((await products.search('RICE-5')).map((p) => p.id), [riceId]);
    expect(await products.search('nothing-matches'), isEmpty);
  });

  test('stock is available locally for the billing screen', () async {
    expect(await products.stockFor(riceId), 10000);
  });

  test('re-importing the catalogue replaces barcodes rather than duplicating them', () async {
    await products.upsertCatalogue(const [
      CatalogueProduct(
        id: soapId,
        sku: 'SOAP-100',
        name: 'Neem Soap 100g',
        gstRateBasisPoints: 1800,
        mrpPaise: 4500,
        sellingPricePaise: 4000,
        barcodes: ['NEW-CODE'],
      ),
    ]);
    expect(await products.findByBarcode('8901234500012'), isNull);
    expect((await products.findByBarcode('NEW-CODE'))?.id, soapId);
  });
}
