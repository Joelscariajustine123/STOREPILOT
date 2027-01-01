import 'package:storepilot_core/storepilot_core.dart';
import 'admin_models.dart';

/// Platform API calls. Each returns a Result so screens can show the failure message.
class AdminApi {
  AdminApi(this._client);

  final ApiClient _client;
  static const String _base = '${ApiEndpoints.version}/admin';

  Future<Result<AdminSession>> login({required String email, required String password}) async {
    final result = await _client.send(
      'POST',
      '$_base/auth/login',
      body: {'email': email, 'password': password},
      authenticated: false,
    );
    return result.map((json) => AdminSession.fromLoginJson(json! as Map<String, dynamic>));
  }

  Future<Result<List<AdminBusiness>>> businesses() async {
    final result = await _client.send('GET', '$_base/businesses');
    return result.map((json) {
      final items = (json! as Map<String, dynamic>)['items'] as List<dynamic>;
      return [for (final item in items) AdminBusiness.fromJson(item as Map<String, dynamic>)];
    });
  }

  Future<Result<AdminBusiness>> business(String id) async {
    final result = await _client.send('GET', '$_base/businesses/$id');
    return result.map((json) => AdminBusiness.fromJson(json! as Map<String, dynamic>));
  }

  Future<Result<AdminBusiness>> createBusiness({
    required String code,
    required String name,
    required String ownerName,
    required String ownerEmail,
    required String ownerPassword,
  }) async {
    final result = await _client.send('POST', '$_base/businesses', body: {
      'code': code,
      'name': name,
      'ownerName': ownerName,
      'ownerEmail': ownerEmail,
      'ownerPassword': ownerPassword,
    });
    return result.map((json) => AdminBusiness.fromJson(json! as Map<String, dynamic>));
  }

  Future<Result<AdminBusiness>> setStatus(String id, BusinessStatus status) async {
    final result = await _client.send(
      'PATCH',
      '$_base/businesses/$id/status',
      body: {'status': status == BusinessStatus.active ? 'ACTIVE' : 'SUSPENDED'},
    );
    return result.map((json) => AdminBusiness.fromJson(json! as Map<String, dynamic>));
  }
}
