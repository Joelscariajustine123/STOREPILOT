import 'package:storepilot_core/storepilot_core.dart';

/// One queued change sent to the server. [clientUuid] is the idempotency key.
class PushEntry {
  const PushEntry({required this.clientUuid, required this.entityType, required this.payload});
  final String clientUuid;
  final String entityType;
  final Map<String, Object?> payload;
}

/// The server's outcome for one entry: SYNCED, PENDING, FAILED or REQUIRES_REVIEW.
class PushOutcome {
  const PushOutcome({required this.clientUuid, required this.status, this.error});
  final String clientUuid;
  final String status;
  final String? error;
}

/// One page of a cursor pull.
class PullPage {
  const PullPage({required this.items, required this.nextCursor, required this.hasMore});
  final List<Map<String, dynamic>> items;
  final String? nextCursor;
  final bool hasMore;
}

class SyncTransportException implements Exception {
  const SyncTransportException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// The network side of sync. Kept behind an interface so the sync logic can be tested without HTTP.
abstract class SyncTransport {
  Future<List<PushOutcome>> push({required String deviceId, required List<PushEntry> entries});
  Future<PullPage> pullProducts(String? cursor);
  Future<PullPage> pullCustomers(String? cursor);
}

class ApiSyncTransport implements SyncTransport {
  ApiSyncTransport(this._api);

  final ApiClient _api;

  @override
  Future<List<PushOutcome>> push({required String deviceId, required List<PushEntry> entries}) async {
    final body = await _call('POST', '${ApiEndpoints.version}/sync/push', body: {
      'deviceId': deviceId,
      'entries': [
        for (final e in entries) {'clientUuid': e.clientUuid, 'entityType': e.entityType, 'payload': e.payload},
      ],
    });
    final results = (body['results'] as List<dynamic>).cast<Map<String, dynamic>>();
    return [
      for (final r in results)
        PushOutcome(clientUuid: r['clientUuid'] as String, status: r['status'] as String, error: r['error'] as String?),
    ];
  }

  @override
  Future<PullPage> pullProducts(String? cursor) => _pull('${ApiEndpoints.version}/sync/products', cursor);

  @override
  Future<PullPage> pullCustomers(String? cursor) => _pull('${ApiEndpoints.version}/sync/customers', cursor);

  Future<PullPage> _pull(String path, String? cursor) async {
    final body = await _call('GET', path, query: {'limit': 200, if (cursor != null) 'cursor': cursor});
    return PullPage(
      items: (body['items'] as List<dynamic>).cast<Map<String, dynamic>>(),
      nextCursor: body['nextCursor'] as String?,
      hasMore: body['hasMore'] as bool,
    );
  }

  Future<Map<String, dynamic>> _call(String method, String path, {Object? body, Map<String, dynamic>? query}) async {
    final result = await _api.send(method, path, body: body, query: query);
    return switch (result) {
      Ok(:final value) => value! as Map<String, dynamic>,
      Err(:final failure) => throw SyncTransportException(failure.message),
    };
  }
}
