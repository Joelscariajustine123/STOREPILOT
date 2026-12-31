import 'package:freezed_annotation/freezed_annotation.dart';

part 'session_user.freezed.dart';
part 'session_user.g.dart';

/// The signed-in user as returned by the API. Permissions drive what the UI shows;
/// the server remains the authority and re-checks every request.
@freezed
abstract class SessionUser with _$SessionUser {
  const factory SessionUser({
    required String id,
    required String name,
    required String email,
    required String businessId,
    String? branchId,
    required String role,
    @Default(<String>[]) List<String> permissions,
  }) = _SessionUser;

  const SessionUser._();

  factory SessionUser.fromJson(Map<String, dynamic> json) => _$SessionUserFromJson(json);

  /// True if the user holds [permission]. Use for showing controls only.
  bool can(String permission) => permissions.contains(permission);

  /// True if the user may act across all branches (not restricted to one).
  bool get isBranchUnrestricted => branchId == null;
}
