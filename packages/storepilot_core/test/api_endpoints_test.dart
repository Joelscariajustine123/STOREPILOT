import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';

void main() {
  test('all endpoints are versioned under /api/v1', () {
    expect(ApiEndpoints.health, startsWith('/api/v1/'));
    expect(ApiEndpoints.login, startsWith('/api/v1/'));
    expect(ApiEndpoints.refresh, startsWith('/api/v1/'));
  });
}
