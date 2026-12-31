import 'package:dio/dio.dart';
import '../errors/failure.dart';
import '../errors/result.dart';
import 'failure_mapper.dart';

typedef AccessTokenReader = Future<String?> Function();

/// Attempts to renew the session. Returns true if a new access token is available.
typedef SessionRefresher = Future<bool> Function();

/// Thin JSON client for the StorePilot API.
///
/// - Attaches the bearer token to authenticated requests.
/// - On a 401, asks [refreshSession] once and retries the request once.
/// - Converts every failure into a typed [Failure]; no exceptions escape.
class ApiClient {
  ApiClient({
    required String baseUrl,
    required AccessTokenReader accessToken,
    required SessionRefresher refreshSession,
    Dio? dio,
  })  : _accessToken = accessToken,
        _refreshSession = refreshSession,
        _dio = dio ??
            Dio(
              BaseOptions(
                baseUrl: baseUrl,
                connectTimeout: const Duration(seconds: 10),
                receiveTimeout: const Duration(seconds: 20),
                headers: const {'Accept': 'application/json'},
                contentType: 'application/json',
              ),
            );

  final AccessTokenReader _accessToken;
  final SessionRefresher _refreshSession;
  final Dio _dio;

  /// Sends a request and returns the decoded JSON body (null for empty responses).
  Future<Result<Object?>> send(
    String method,
    String path, {
    Object? body,
    Map<String, dynamic>? query,
    bool authenticated = true,
  }) async {
    try {
      final response = await _execute(
        method,
        path,
        body: body,
        query: query,
        authenticated: authenticated,
        retried: false,
      );
      final data = response.data;
      return Ok(data is String && data.isEmpty ? null : data);
    } on DioException catch (error) {
      return Err(failureFromDio(error));
    }
  }

  Future<Response<dynamic>> _execute(
    String method,
    String path, {
    Object? body,
    Map<String, dynamic>? query,
    required bool authenticated,
    required bool retried,
  }) async {
    final headers = <String, String>{};
    if (authenticated) {
      final token = await _accessToken();
      if (token != null) headers['Authorization'] = 'Bearer $token';
    }
    try {
      return await _dio.request<dynamic>(
        path,
        data: body,
        queryParameters: query,
        options: Options(method: method, headers: headers),
      );
    } on DioException catch (error) {
      final unauthorized = error.response?.statusCode == 401;
      if (authenticated && unauthorized && !retried && await _refreshSession()) {
        return _execute(method, path, body: body, query: query, authenticated: authenticated, retried: true);
      }
      rethrow;
    }
  }
}
