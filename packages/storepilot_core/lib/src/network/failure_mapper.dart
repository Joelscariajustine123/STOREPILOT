import 'package:dio/dio.dart';
import '../errors/failure.dart';

/// Maps a transport error to a [Failure]. Uses the API's error envelope
/// `{ "error": { "code", "message", "details" } }` when present.
Failure failureFromDio(DioException error) {
  final response = error.response;
  if (response == null) {
    return const NetworkFailure();
  }

  final body = response.data;
  String? code;
  String? message;
  Map<String, String> fields = const {};
  if (body is Map && body['error'] is Map) {
    final envelope = body['error'] as Map;
    code = envelope['code'] as String?;
    message = envelope['message'] as String?;
    final details = envelope['details'];
    if (details is List) {
      fields = {
        for (final item in details.whereType<Map>())
          if (item['path'] is String && item['message'] is String) item['path'] as String: item['message'] as String,
      };
    }
  }

  switch (response.statusCode) {
    case 400:
      return ValidationFailure(message ?? 'Please check the details and try again.', code: code, fields: fields);
    case 401:
      return UnauthorizedFailure(message: message, code: code);
    case 403:
      return ForbiddenFailure(message: message, code: code);
    case 404:
      return NotFoundFailure(message: message, code: code);
    case 409:
      return ConflictFailure(message ?? 'This conflicts with existing data.', code: code);
    case 423:
      return LockedFailure(message ?? 'Account is temporarily locked.', code: code);
    case final status? when status >= 500:
      return ServerFailure(code: code);
    default:
      return ServerFailure(message: message ?? 'Unexpected response from the server.', code: code);
  }
}
