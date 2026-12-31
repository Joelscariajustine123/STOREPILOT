import 'package:freezed_annotation/freezed_annotation.dart';
import 'session_user.dart';

part 'auth_session.freezed.dart';
part 'auth_session.g.dart';

/// Token pair and profile returned by login and refresh.
@freezed
abstract class AuthSession with _$AuthSession {
  const factory AuthSession({
    required String accessToken,
    required int expiresIn,
    required String refreshToken,
    required int refreshExpiresIn,
    required SessionUser user,
  }) = _AuthSession;

  factory AuthSession.fromJson(Map<String, dynamic> json) => _$AuthSessionFromJson(json);
}
