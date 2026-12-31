import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'support/scripted_adapter.dart';
import 'package:storepilot_owner/src/app/owner_app.dart';

const _salesBody = {
  'days': [
    {'day': '2026-03-01', 'bills': 2, 'subtotal': '200.00', 'discount': '0.00', 'tax': '36.00', 'grandTotal': '236.00', 'refunds': '0.00', 'net': '236.00'},
    {'day': '2026-03-02', 'bills': 1, 'subtotal': '100.00', 'discount': '0.00', 'tax': '18.00', 'grandTotal': '118.00', 'refunds': '50.00', 'net': '68.00'},
  ],
  'totals': {'bills': 3, 'grandTotal': '354.00', 'refunds': '50.00', 'net': '304.00'},
};

const _profitBody = {
  'netSales': '300.00',
  'costOfGoodsEstimated': '180.00',
  'grossProfit': '120.00',
  'expenses': '145.50',
  'netProfit': '-25.50',
};

const _gstBody = {
  'rows': [
    {'rate': '18.00', 'outputTaxable': '400.00', 'outputTax': '72.00', 'inputTaxable': '100.00', 'inputTax': '18.00', 'netTax': '54.00'},
  ],
  'totals': {'outputTax': '72.00', 'inputTax': '18.00', 'netPayable': '54.00'},
};

ScriptedHandler _handler({bool receivablesForbidden = false}) {
  return (o) {
    final path = o.path;
    if (path.endsWith('/reports/sales')) return (status: 200, body: _salesBody);
    if (path.endsWith('/reports/profit-loss')) return (status: 200, body: _profitBody);
    if (path.endsWith('/reports/gst')) return (status: 200, body: _gstBody);
    if (path.endsWith('/reports/stock-valuation')) return (status: 200, body: {'branchId': null, 'items': [], 'totalValue': '5000.00'});
    if (path.endsWith('/reports/receivables')) {
      return receivablesForbidden
          ? (status: 403, body: {'error': {'code': 'FORBIDDEN', 'message': 'Forbidden'}})
          : (status: 200, body: {'items': [{'customerId': 'c1'}], 'totalOutstanding': '250.00'});
    }
    if (path.endsWith('/reports/payables')) return (status: 200, body: {'items': [], 'totalPayable': '0.00'});
    return (status: 500, body: null);
  };
}

Future<ProviderContainer> _signedIn(WidgetTester tester, {bool receivablesForbidden = false}) async {
  final storage = InMemorySessionStorage();
  await storage.write(const StoredSession(
    accessToken: 'a',
    refreshToken: 'r',
    user: SessionUser(id: 'u1', name: 'Ravi', email: 'ravi@example.com', businessId: 'b1', role: 'OWNER', permissions: ['reports:read']),
  ));
  late final AuthRepository repo;
  final api = ApiClient(
    baseUrl: 'http://test.local',
    accessToken: () async => (await storage.read())?.accessToken,
    refreshSession: () => repo.refreshSession(),
    dio: scriptedDio(_handler(receivablesForbidden: receivablesForbidden)),
  );
  repo = AuthRepository(api: api, storage: storage);
  return ProviderContainer(overrides: [
    sessionStorageProvider.overrideWithValue(storage),
    apiClientProvider.overrideWithValue(api),
    authRepositoryProvider.overrideWithValue(repo),
  ]);
}

Future<void> _pump(WidgetTester tester, ProviderContainer container) async {
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const OwnerApp()));
  await tester.pumpAndSettle();
}

/// Scrolls the dashboard list until the button is built, then taps it.
Future<void> _tapVisible(WidgetTester tester, Key key) async {
  await tester.scrollUntilVisible(find.byKey(key), 200, scrollable: find.byType(Scrollable).first);
  await tester.tap(find.byKey(key));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('dashboard shows sales, profit, stock and balances from the reports API', (tester) async {
    final container = await _signedIn(tester);
    addTearDown(container.dispose);
    await _pump(tester, container);

    expect(find.text('₹354.00'), findsOneWidget);
    expect(find.textContaining('3 bills'), findsOneWidget);
    expect(find.textContaining('-₹25.50'), findsOneWidget);
    expect(find.textContaining('₹5,000.00'), findsOneWidget);
    expect(find.textContaining('₹250.00 from 1 customers'), findsOneWidget);
  });

  testWidgets('a card the account cannot read shows a note and the others still load', (tester) async {
    final container = await _signedIn(tester, receivablesForbidden: true);
    addTearDown(container.dispose);
    await _pump(tester, container);

    expect(find.text('Not available for your account'), findsOneWidget);
    expect(find.text('₹354.00'), findsOneWidget);
  });

  testWidgets('switching to today reloads the sales card for that period', (tester) async {
    final container = await _signedIn(tester);
    addTearDown(container.dispose);
    await _pump(tester, container);

    await tester.tap(find.byKey(const Key('periodToday')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('card-sales')), findsOneWidget);
  });

  testWidgets('sales by day lists each day with its net amount', (tester) async {
    final container = await _signedIn(tester);
    addTearDown(container.dispose);
    await _pump(tester, container);

    await _tapVisible(tester, const Key('openSales'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('day-2026-03-02')), findsOneWidget);
    expect(find.textContaining('refunds ₹50.00'), findsOneWidget);
  });

  testWidgets('profit and GST screen shows the P&L lines and the net GST payable', (tester) async {
    final container = await _signedIn(tester);
    addTearDown(container.dispose);
    await _pump(tester, container);

    await _tapVisible(tester, const Key('openReports'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('profitTable')), findsOneWidget);
    expect(find.text('GST 18.00%'), findsOneWidget);
    expect(find.text('Net GST payable'), findsOneWidget);
    expect(find.text('₹54.00'), findsNWidgets(2)); // row net tax and the payable total
  });
}
