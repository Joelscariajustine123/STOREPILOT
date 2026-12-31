import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'support/scripted_adapter.dart';

DioException _error(int status, Object? body) => DioException(
      requestOptions: RequestOptions(path: '/x'),
      response: Response(requestOptions: RequestOptions(path: '/x'), statusCode: status, data: body),
    );

void main() {
  test('transport errors without a response map to NetworkFailure', () {
    final failure = failureFromDio(DioException(requestOptions: RequestOptions(path: '/x')));
    expect(failure, isA<NetworkFailure>());
  });

  test('uses the API error envelope for message and code', () {
    final failure = failureFromDio(_error(423, {
      'error': {'code': 'ACCOUNT_LOCKED', 'message': 'Account is temporarily locked.'},
    }));
    expect(failure, isA<LockedFailure>());
    expect(failure.code, 'ACCOUNT_LOCKED');
    expect(failure.message, 'Account is temporarily locked.');
  });

  test('extracts field-level validation messages', () {
    final failure = failureFromDio(_error(400, {
      'error': {
        'code': 'VALIDATION_ERROR',
        'message': 'Request validation failed',
        'details': [
          {'path': 'email', 'message': 'Invalid email address'},
        ],
      },
    }));
    expect(failure, isA<ValidationFailure>());
    expect((failure as ValidationFailure).fields, {'email': 'Invalid email address'});
  });

  test('maps status codes to the expected failure types', () {
    expect(failureFromDio(_error(401, null)), isA<UnauthorizedFailure>());
    expect(failureFromDio(_error(403, null)), isA<ForbiddenFailure>());
    expect(failureFromDio(_error(404, null)), isA<NotFoundFailure>());
    expect(failureFromDio(_error(409, null)), isA<ConflictFailure>());
    expect(failureFromDio(_error(503, null)), isA<ServerFailure>());
  });

  test('server failures never leak internal detail', () {
    final failure = failureFromDio(_error(500, {
      'error': {'code': 'INTERNAL_ERROR', 'message': 'SQLSTATE 23505 on table "User"'},
    }));
    expect(failure, isA<ServerFailure>());
    expect(failure.message, isNot(contains('SQLSTATE')));
  });

  test('ApiClient returns Err instead of throwing', () async {
    final client = ApiClient(
      baseUrl: 'http://test.local',
      accessToken: () async => null,
      refreshSession: () async => false,
      dio: scriptedDio((_) => (status: 409, body: {'error': {'code': 'CONFLICT', 'message': 'Duplicate'}})),
    );
    final result = await client.send('POST', '/x', authenticated: false);
    expect(result, isA<Err<Object?>>());
  });
}
