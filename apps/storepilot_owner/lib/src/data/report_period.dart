/// An inclusive reporting period in UTC calendar days, as the API expects (YYYY-MM-DD).
final class ReportPeriod {
  const ReportPeriod({required this.from, required this.to});

  /// Today only, in UTC.
  factory ReportPeriod.today(DateTime now) {
    final day = formatDay(now);
    return ReportPeriod(from: day, to: day);
  }

  /// From the first day of the current UTC month up to today.
  factory ReportPeriod.thisMonth(DateTime now) {
    final utc = now.toUtc();
    return ReportPeriod(from: formatDay(DateTime.utc(utc.year, utc.month)), to: formatDay(utc));
  }

  final String from;
  final String to;

  static String formatDay(DateTime value) {
    final utc = value.toUtc();
    return '${utc.year.toString().padLeft(4, '0')}-${utc.month.toString().padLeft(2, '0')}-${utc.day.toString().padLeft(2, '0')}';
  }

  @override
  bool operator ==(Object other) => other is ReportPeriod && other.from == from && other.to == to;

  @override
  int get hashCode => Object.hash(from, to);

  @override
  String toString() => from == to ? from : '$from to $to';
}
