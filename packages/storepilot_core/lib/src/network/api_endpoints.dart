/// Versioned REST endpoint paths. All business APIs live under /api/v1.
abstract final class ApiEndpoints {
  static const String version = '/api/v1';
  static const String health = '$version/health';
  static const String login = '$version/auth/login';
  static const String refresh = '$version/auth/refresh';
  static const String logout = '$version/auth/logout';
  static const String me = '$version/auth/me';
  static const String users = '$version/users';
  static const String roles = '$version/roles';
}
