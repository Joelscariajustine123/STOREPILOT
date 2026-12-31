import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_pos/src/domain/enums.dart';
import 'package:storepilot_pos/src/domain/sale_draft.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';
import 'package:storepilot_pos/src/data/repositories/sales_repository.dart';
import 'package:uuid/uuid.dart';
import 'support/pos_test_helpers.dart';

const _uuid = Uuid();

SaleDraft _draft({
  String? clientUuid,
  int soapQty = 2000,
  List<PaymentDraft>? payments,
}) {
  // 2 x Neem Soap at 40.00 = 80.00 (taxable base), GST 18% = 14.40 included in price model below.
  return SaleDraft(
    clientUuid: clientUuid ?? _uuid.v4(),
    billNumber: 'MAIN-000001',
    cashierId: cashierId,
    branchId: branchId,
    lines: [
      SaleLineDraft(
        productId: soapId,
        productName: 'Neem Soap 100g',
        quantityMilli: soapQty,
        unitPricePaise: 4000,
        discountPaise: 0,
        gstRateBasisPoints: 1800,
        taxPaise: 1220,
        lineTotalPaise: soapQty ~/ 1000 * 4000,
      ),
    ],
    payments: payments ?? [const PaymentDraft(method: PaymentMethod.cash, amountPaise: 8000)],
    subtotalPaise: soapQty ~/ 1000 * 4000,
    discountPaise: 0,
    taxPaise: 1220,
    roundOffPaise: 0,
    grandTotalPaise: soapQty ~/ 1000 * 4000,
  );
}

void main() {
  late PosDatabase db;
  late SalesRepository sales;

  setUp(() async {
    db = await seededDatabase();
    sales = SalesRepository(db, clock: () => DateTime.utc(2026, 1, 1, 10));
  });

  tearDown(() => db.close());

  test('a bill is stored with lines, payments, outbox entry and deducted stock', () async {
    final draft = _draft();
    final result = await sales.recordSale(draft);

    expect(result.created, isTrue);
    expect(result.sale.grandTotalPaise, 8000);
    expect((await db.salesDao.itemsOf(draft.clientUuid)).length, 1);
    expect((await db.salesDao.paymentsOf(draft.clientUuid)).single.amountPaise, 8000);

    final outbox = await db.outboxDao.findByKey(draft.clientUuid);
    expect(outbox?.status, OutboxStatus.pending);
    expect(outbox?.payload, contains('"grandTotal":"80.00"'));

    expect(await db.productDao.stockFor(soapId), 18000); // 20.000 - 2.000
  });

  test('saving the same client UUID twice creates nothing new', () async {
    final draft = _draft();
    final first = await sales.recordSale(draft);
    final second = await sales.recordSale(draft);

    expect(first.created, isTrue);
    expect(second.created, isFalse);
    expect(second.sale.id, first.sale.id);
    expect(await db.productDao.stockFor(soapId), 18000, reason: 'stock must not be deducted twice');
    expect((await db.outboxDao.pending()).length, 1);
  });

  test('payments that do not cover the total are rejected and nothing is written', () async {
    final draft = _draft(payments: [const PaymentDraft(method: PaymentMethod.cash, amountPaise: 1000)]);
    await expectLater(sales.recordSale(draft), throwsA(isA<InvalidSaleException>()));
    expect(await db.salesDao.findById(draft.clientUuid), isNull);
    expect(await db.productDao.stockFor(soapId), 20000);
  });

  test('a non-UUID v4 client id is rejected', () async {
    final problems = _draft(clientUuid: 'not-a-uuid').validate();
    expect(problems, contains('clientUuid must be a UUID v4'));
  });

  test('zero or negative quantities are rejected', () {
    expect(_draft(soapQty: 0).validate(), contains('quantity must be positive for Neem Soap 100g'));
  });

  test('change due is calculated from tendered amount', () {
    final draft = _draft(payments: [const PaymentDraft(method: PaymentMethod.cash, amountPaise: 10000)]);
    expect(draft.changePaise, 2000);
  });

  test('a sale payload carries rupee strings matching the API contract', () {
    final payload = _draft().toSyncPayload(DateTime.utc(2026, 1, 1));
    expect(payload['grandTotal'], '80.00');
    expect((payload['lines'] as List).single, containsPair('quantity', '2.000'));
    expect((payload['payments'] as List).single, containsPair('method', 'CASH'));
  });
}
