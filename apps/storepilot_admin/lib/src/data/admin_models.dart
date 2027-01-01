import 'package:storepilot_core/storepilot_core.dart';

/// A platform operator's signed-in session. Held in memory only; operators sign in again after restart.
final class AdminSession {
  const AdminSession({required this.accessToken, required this.name, required this.email});

  factory AdminSession.fromLoginJson(Map<String, dynamic> json) {
    final admin = json['admin'] as Map<String, dynamic>;
    return AdminSession(
      accessToken: json['accessToken'] as String,
      name: admin['name'] as String,
      email: admin['email'] as String,
    );
  }

  final String accessToken;
  final String name;
  final String email;
}

/// Transaction amounts for one business. Amounts are decimal strings from the API.
final class BusinessTotals {
  const BusinessTotals({
    required this.bills,
    required this.grossAmount,
    required this.refundAmount,
    required this.netAmount,
    required this.lastSaleAt,
  });

  factory BusinessTotals.fromJson(Map<String, dynamic> json) => BusinessTotals(
        bills: (json['bills'] as num).toInt(),
        grossAmount: json['grossAmount'] as String,
        refundAmount: json['refundAmount'] as String,
        netAmount: json['netAmount'] as String,
        lastSaleAt: json['lastSaleAt'] == null ? null : DateTime.parse(json['lastSaleAt'] as String),
      );

  final int bills;
  final String grossAmount;
  final String refundAmount;
  final String netAmount;
  final DateTime? lastSaleAt;

  static const BusinessTotals empty = BusinessTotals(
    bills: 0,
    grossAmount: '0.00',
    refundAmount: '0.00',
    netAmount: '0.00',
    lastSaleAt: null,
  );
}

final class BusinessOwner {
  const BusinessOwner({required this.name, required this.email, required this.isActive});

  factory BusinessOwner.fromJson(Map<String, dynamic> json) => BusinessOwner(
        name: json['name'] as String,
        email: json['email'] as String,
        isActive: json['isActive'] as bool,
      );

  final String name;
  final String email;
  final bool isActive;
}

enum BusinessStatus { active, suspended }

final class AdminBusiness {
  const AdminBusiness({
    required this.id,
    required this.code,
    required this.name,
    required this.status,
    required this.createdAt,
    required this.owners,
    required this.staffCount,
    required this.totals,
  });

  factory AdminBusiness.fromJson(Map<String, dynamic> json) => AdminBusiness(
        id: json['id'] as String,
        code: json['code'] as String,
        name: json['name'] as String,
        status: json['status'] == 'SUSPENDED' ? BusinessStatus.suspended : BusinessStatus.active,
        createdAt: DateTime.parse(json['createdAt'] as String),
        owners: [for (final o in json['owners'] as List<dynamic>) BusinessOwner.fromJson(o as Map<String, dynamic>)],
        staffCount: (json['staffCount'] as num).toInt(),
        totals: BusinessTotals.fromJson(json['totals'] as Map<String, dynamic>),
      );

  final String id;
  final String code;
  final String name;
  final BusinessStatus status;
  final DateTime createdAt;
  final List<BusinessOwner> owners;
  final int staffCount;
  final BusinessTotals totals;

  bool get isActive => status == BusinessStatus.active;

  /// Net of refunds, as Money, for summing across businesses.
  Money get net => Money.parse(totals.netAmount);
}

/// Sums net sales across businesses without floating point.
Money sumNet(Iterable<AdminBusiness> businesses) =>
    businesses.fold(Money.zero, (total, b) => total + b.net);
