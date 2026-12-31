import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'owner_router.dart';

class OwnerApp extends ConsumerWidget {
  const OwnerApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp.router(
      title: '${AppConfig.appName} Owner',
      debugShowCheckedModeBanner: false,
      theme: buildStorePilotTheme(Brightness.light),
      darkTheme: buildStorePilotTheme(Brightness.dark),
      routerConfig: ref.watch(ownerRouterProvider),
    );
  }
}
