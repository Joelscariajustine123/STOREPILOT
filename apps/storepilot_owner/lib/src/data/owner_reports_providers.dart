import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'owner_reports.dart';
import 'report_period.dart';

final Provider<OwnerReportsRepository> ownerReportsRepositoryProvider = Provider<OwnerReportsRepository>(
  (ref) => OwnerReportsRepository(ref.watch(apiClientProvider)),
);

final salesProvider = FutureProvider.autoDispose.family<Result<SalesReport>, ReportPeriod>(
  (ref, period) => ref.watch(ownerReportsRepositoryProvider).sales(period),
);

final profitProvider = FutureProvider.autoDispose.family<Result<ProfitLoss>, ReportPeriod>(
  (ref, period) => ref.watch(ownerReportsRepositoryProvider).profitAndLoss(period),
);

final gstProvider = FutureProvider.autoDispose.family<Result<GstReport>, ReportPeriod>(
  (ref, period) => ref.watch(ownerReportsRepositoryProvider).gst(period),
);

final stockValueProvider = FutureProvider.autoDispose<Result<StockValue>>(
  (ref) => ref.watch(ownerReportsRepositoryProvider).stockValuation(),
);

final receivablesProvider = FutureProvider.autoDispose<Result<OutstandingTotal>>(
  (ref) => ref.watch(ownerReportsRepositoryProvider).receivables(),
);

final payablesProvider = FutureProvider.autoDispose<Result<OutstandingTotal>>(
  (ref) => ref.watch(ownerReportsRepositoryProvider).payables(),
);
