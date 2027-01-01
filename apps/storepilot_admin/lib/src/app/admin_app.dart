import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'admin_router.dart';

class AdminApp extends ConsumerWidget {
  const AdminApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp.router(
      title: '${AppConfig.appName} Admin',
      debugShowCheckedModeBanner: false,
      theme: buildStorePilotTheme(Brightness.light),
      darkTheme: buildStorePilotTheme(Brightness.dark),
      routerConfig: ref.watch(adminRouterProvider),
    );
  }
}
