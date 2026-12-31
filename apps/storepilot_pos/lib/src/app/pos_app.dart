import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'pos_router.dart';

class PosApp extends ConsumerWidget {
  const PosApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp.router(
      title: '${AppConfig.appName} POS',
      debugShowCheckedModeBanner: false,
      theme: buildStorePilotTheme(Brightness.light),
      darkTheme: buildStorePilotTheme(Brightness.dark),
      routerConfig: ref.watch(posRouterProvider),
    );
  }
}
