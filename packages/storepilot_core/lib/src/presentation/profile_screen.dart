import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../auth/auth_providers.dart';
import '../auth/permissions.dart';
import '../auth/session_controller.dart';
import '../auth/session_user.dart';
import '../theme/storepilot_colors.dart';

/// Human-readable names for each permission, in the order they are shown.
const List<(String, String)> permissionLabels = [
  (Permissions.billingCreate, 'Create bills and take payments'),
  (Permissions.billingCancel, 'Cancel bills'),
  (Permissions.billingReturn, 'Returns and refunds'),
  (Permissions.productRead, 'View products and prices'),
  (Permissions.productWrite, 'Add and edit products'),
  (Permissions.inventoryRead, 'View stock'),
  (Permissions.inventoryAdjust, 'Adjust stock and record damage'),
  (Permissions.purchaseWrite, 'Purchase orders and invoices'),
  (Permissions.supplierWrite, 'Suppliers and supplier payments'),
  (Permissions.customerWrite, 'Customers, credit and collections'),
  (Permissions.expenseWrite, 'Record expenses'),
  (Permissions.cashManage, 'Open and close cash registers'),
  (Permissions.reportsRead, 'Sales, profit and GST reports'),
  (Permissions.auditRead, 'Audit log'),
  (Permissions.syncManage, 'Sync issues'),
  (Permissions.userManage, 'Manage users'),
];

/// Display name for a role key such as OWNER or CASHIER.
String roleLabel(String role) => switch (role) {
      'SUPER_ADMIN' => 'Super admin',
      'OWNER' => 'Owner',
      'MANAGER' => 'Manager',
      'CASHIER' => 'Cashier',
      'ACCOUNTANT' => 'Accountant',
      _ => role,
    };

/// The signed-in user's profile: identity, role, branch, and which parts of the app
/// that role can use. Shared by the POS and owner apps.
class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key, required this.appName});

  final String appName;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionControllerProvider);
    if (session is! SessionSignedIn) {
      return const Scaffold(body: Center(child: Text('Sign in to see your profile')));
    }
    final user = session.user;
    final theme = Theme.of(context);
    final granted = permissionLabels.where((entry) => user.can(entry.$1)).length;

    return Scaffold(
      appBar: AppBar(title: const Text('My profile')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            key: const Key('profileCard'),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(user.name, key: const Key('profileName'), style: theme.textTheme.titleLarge),
                  const SizedBox(height: 4),
                  Text(user.email),
                  const SizedBox(height: 12),
                  Text('Role: ${roleLabel(user.role)}', key: const Key('profileRole')),
                  Text(user.isBranchUnrestricted ? 'Branch: all branches' : 'Branch: assigned branch only'),
                  const SizedBox(height: 8),
                  Text('$granted of ${permissionLabels.length} permissions in $appName'),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Text('What your role can do', style: theme.textTheme.titleMedium),
          const SizedBox(height: 4),
          for (final (permission, label) in permissionLabels)
            _PermissionTile(permission: permission, label: label, user: user),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            key: const Key('profileSignOut'),
            onPressed: () => ref.read(sessionControllerProvider.notifier).logout(),
            icon: const Icon(Icons.logout),
            label: const Text('Sign out'),
          ),
        ],
      ),
    );
  }
}

class _PermissionTile extends StatelessWidget {
  const _PermissionTile({required this.permission, required this.label, required this.user});

  final String permission;
  final String label;
  final SessionUser user;

  @override
  Widget build(BuildContext context) {
    final allowed = user.can(permission);
    return ListTile(
      key: Key('permission-$permission'),
      dense: true,
      leading: Icon(
        allowed ? Icons.check_circle : Icons.lock_outline,
        color: allowed ? StorePilotColors.success : Theme.of(context).disabledColor,
      ),
      title: Text(label),
      subtitle: Text(allowed ? 'Allowed' : 'Not included in this role'),
    );
  }
}
