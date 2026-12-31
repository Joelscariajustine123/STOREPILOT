import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_owner/src/data/report_period.dart';

void main() {
  test('today is a single UTC day', () {
    final p = ReportPeriod.today(DateTime.utc(2026, 3, 14, 23, 30));
    expect(p.from, '2026-03-14');
    expect(p.to, '2026-03-14');
  });

  test('this month runs from the first UTC day to today', () {
    final p = ReportPeriod.thisMonth(DateTime.utc(2026, 3, 14, 9));
    expect(p.from, '2026-03-01');
    expect(p.to, '2026-03-14');
  });

  test('periods compare by value so providers can be keyed on them', () {
    expect(ReportPeriod.thisMonth(DateTime.utc(2026, 3, 2)), ReportPeriod.thisMonth(DateTime.utc(2026, 3, 2)));
    expect(ReportPeriod.today(DateTime.utc(2026, 3, 2)) == ReportPeriod.today(DateTime.utc(2026, 3, 3)), isFalse);
  });
}
