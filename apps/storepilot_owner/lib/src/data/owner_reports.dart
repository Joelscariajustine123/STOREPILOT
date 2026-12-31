import 'package:storepilot_core/storepilot_core.dart';
import 'report_period.dart';

/// Typed read models for the owner's reports. Money stays as API decimal strings until display.
final class SalesDay {
  const SalesDay({required this.day, required this.bills, required this.grandTotal, required this.refunds, required this.net});
  factory SalesDay.fromJson(Map<String, dynamic> json) => SalesDay(
        day: json['day'] as String,
        bills: json['bills'] as int,
        grandTotal: json['grandTotal'] as String,
        refunds: json['refunds'] as String,
        net: json['net'] as String,
      );
  final String day;
  final int bills;
  final String grandTotal;
  final String refunds;
  final String net;
}

final class SalesReport {
  const SalesReport({required this.days, required this.bills, required this.grandTotal, required this.net});
  factory SalesReport.fromJson(Map<String, dynamic> json) {
    final totals = json['totals'] as Map<String, dynamic>;
    return SalesReport(
      days: [for (final d in json['days'] as List<dynamic>) SalesDay.fromJson(d as Map<String, dynamic>)],
      bills: totals['bills'] as int,
      grandTotal: totals['grandTotal'] as String,
      net: totals['net'] as String,
    );
  }
  final List<SalesDay> days;
  final int bills;
  final String grandTotal;
  final String net;
}

final class ProfitLoss {
  const ProfitLoss({
    required this.netSales,
    required this.costOfGoods,
    required this.grossProfit,
    required this.expenses,
    required this.netProfit,
  });
  factory ProfitLoss.fromJson(Map<String, dynamic> json) => ProfitLoss(
        netSales: json['netSales'] as String,
        costOfGoods: json['costOfGoodsEstimated'] as String,
        grossProfit: json['grossProfit'] as String,
        expenses: json['expenses'] as String,
        netProfit: json['netProfit'] as String,
      );
  final String netSales;
  final String costOfGoods;
  final String grossProfit;
  final String expenses;
  final String netProfit;
}

final class GstRow {
  const GstRow({required this.rate, required this.outputTax, required this.inputTax, required this.netTax});
  factory GstRow.fromJson(Map<String, dynamic> json) => GstRow(
        rate: json['rate'] as String,
        outputTax: json['outputTax'] as String,
        inputTax: json['inputTax'] as String,
        netTax: json['netTax'] as String,
      );
  final String rate;
  final String outputTax;
  final String inputTax;
  final String netTax;
}

final class GstReport {
  const GstReport({required this.rows, required this.outputTax, required this.inputTax, required this.netPayable});
  factory GstReport.fromJson(Map<String, dynamic> json) {
    final totals = json['totals'] as Map<String, dynamic>;
    return GstReport(
      rows: [for (final r in json['rows'] as List<dynamic>) GstRow.fromJson(r as Map<String, dynamic>)],
      outputTax: totals['outputTax'] as String,
      inputTax: totals['inputTax'] as String,
      netPayable: totals['netPayable'] as String,
    );
  }
  final List<GstRow> rows;
  final String outputTax;
  final String inputTax;
  final String netPayable;
}

final class StockValue {
  const StockValue({required this.totalValue});
  factory StockValue.fromJson(Map<String, dynamic> json) => StockValue(totalValue: json['totalValue'] as String);
  final String totalValue;
}

/// Amount owed by customers or to suppliers, with the number of parties.
final class OutstandingTotal {
  const OutstandingTotal({required this.total, required this.parties});
  final String total;
  final int parties;
}

/// Read-only calls to the reports API. Each returns a Result so screens can show failures per card.
class OwnerReportsRepository {
  OwnerReportsRepository(this._api);

  final ApiClient _api;

  Future<Result<T>> _get<T>(String path, Map<String, dynamic>? query, T Function(Map<String, dynamic>) parse) async {
    final result = await _api.send('GET', path, query: query);
    return switch (result) {
      Ok(:final value) => Ok(parse(value! as Map<String, dynamic>)),
      Err(:final failure) => Err(failure),
    };
  }

  Future<Result<SalesReport>> sales(ReportPeriod period) =>
      _get('${ApiEndpoints.version}/reports/sales', _range(period), SalesReport.fromJson);

  Future<Result<ProfitLoss>> profitAndLoss(ReportPeriod period) =>
      _get('${ApiEndpoints.version}/reports/profit-loss', _range(period), ProfitLoss.fromJson);

  Future<Result<GstReport>> gst(ReportPeriod period) =>
      _get('${ApiEndpoints.version}/reports/gst', _range(period), GstReport.fromJson);

  Future<Result<StockValue>> stockValuation() =>
      _get('${ApiEndpoints.version}/reports/stock-valuation', null, StockValue.fromJson);

  Future<Result<OutstandingTotal>> receivables() => _get(
        '${ApiEndpoints.version}/reports/receivables',
        null,
        (j) => OutstandingTotal(total: j['totalOutstanding'] as String, parties: (j['items'] as List<dynamic>).length),
      );

  Future<Result<OutstandingTotal>> payables() => _get(
        '${ApiEndpoints.version}/reports/payables',
        null,
        (j) => OutstandingTotal(total: j['totalPayable'] as String, parties: (j['items'] as List<dynamic>).length),
      );

  Map<String, dynamic> _range(ReportPeriod period) => {'from': period.from, 'to': period.to};
}
