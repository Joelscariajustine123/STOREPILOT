import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_admin/src/data/admin_models.dart';

Map<String, dynamic> businessJson({
  String id = 'b1',
  String status = 'ACTIVE',
  String net = '180.00',
  int bills = 2,
  String? lastSaleAt = '2027-01-01T06:02:34.877Z',
}) =>
    {
      'id': id,
      'code': 'acme-stores',
      'name': 'Acme Stores',
      'status': status,
      'createdAt': '2026-12-01T00:00:00.000Z',
      'owners': [
        {'name': 'Owner', 'email': 'owner@acme.test', 'isActive': true},
      ],
      'staffCount': 4,
      'totals': {
        'bills': bills,
        'grossAmount': '200.00',
        'refundAmount': '20.00',
        'netAmount': net,
        'lastSaleAt': lastSaleAt,
      },
    };

void main() {
  test('parses a business with owners and totals', () {
    final business = AdminBusiness.fromJson(businessJson());
    expect(business.name, 'Acme Stores');
    expect(business.isActive, isTrue);
    expect(business.owners.single.email, 'owner@acme.test');
    expect(business.staffCount, 4);
    expect(business.totals.bills, 2);
    expect(business.totals.lastSaleAt, isNotNull);
  });

  test('a suspended business and one with no sales parse correctly', () {
    final business = AdminBusiness.fromJson(businessJson(status: 'SUSPENDED', bills: 0, lastSaleAt: null));
    expect(business.status, BusinessStatus.suspended);
    expect(business.isActive, isFalse);
    expect(business.totals.lastSaleAt, isNull);
  });

  test('net totals are summed exactly in paise across businesses', () {
    final businesses = [
      AdminBusiness.fromJson(businessJson(id: 'a', net: '0.10')),
      AdminBusiness.fromJson(businessJson(id: 'b', net: '0.20')),
      AdminBusiness.fromJson(businessJson(id: 'c', net: '1250000.00')),
    ];
    expect(sumNet(businesses).paise, 125000030);
    expect(sumNet(businesses).display, '₹12,50,000.30');
  });

  test('an empty business list sums to zero', () {
    expect(sumNet(const []).paise, 0);
  });

  test('the login response becomes a session', () {
    final session = AdminSession.fromLoginJson({
      'accessToken': 'token',
      'admin': {'id': 'op', 'name': 'Ops', 'email': 'ops@example.test'},
    });
    expect(session.accessToken, 'token');
    expect(session.name, 'Ops');
  });
}
