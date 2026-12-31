import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_core/storepilot_core.dart';

void main() {
  const user = SessionUser(
    id: 'u1',
    name: 'Asha',
    email: 'asha@example.com',
    businessId: 'b1',
    role: 'CASHIER',
    permissions: ['billing:create'],
  );

  test('can() reflects granted permissions only', () {
    expect(user.can(Permissions.billingCreate), isTrue);
    expect(user.can(Permissions.userManage), isFalse);
  });

  test('round-trips through JSON for secure storage', () {
    final restored = SessionUser.fromJson(user.toJson());
    expect(restored, user);
    expect(restored.isBranchUnrestricted, isTrue);
  });

  test('a branch-scoped user is restricted', () {
    final scoped = user.copyWith(branchId: 'br-1');
    expect(scoped.isBranchUnrestricted, isFalse);
  });
}
