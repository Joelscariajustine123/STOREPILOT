import 'dart:convert';
import 'package:dio/dio.dart';

typedef ScriptedHandler = ({int status, Object? body}) Function(RequestOptions options);

/// Replaces the network with a handler, so tests exercise the real Dio pipeline.
class ScriptedAdapter implements HttpClientAdapter {
  ScriptedAdapter(this.handler);

  final ScriptedHandler handler;
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<List<int>>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    final reply = handler(options);
    final payload = reply.body == null ? '' : jsonEncode(reply.body);
    return ResponseBody.fromString(
      payload,
      reply.status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

Dio scriptedDio(ScriptedHandler handler, {String baseUrl = 'http://test.local'}) {
  final dio = Dio(BaseOptions(baseUrl: baseUrl, contentType: 'application/json'));
  dio.httpClientAdapter = ScriptedAdapter(handler);
  return dio;
}
