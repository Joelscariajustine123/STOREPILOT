import 'package:flutter/material.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'pos_router.dart';

class PosApp extends StatelessWidget {
  const PosApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(
      title: '${AppConfig.appName} POS',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: StorePilotColors.brandTeal),
        useMaterial3: true,
      ),
      routerConfig: buildPosRouter(),
    );
  }
}
