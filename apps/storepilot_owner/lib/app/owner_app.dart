import 'package:flutter/material.dart';
import 'package:storepilot_core/storepilot_core.dart';
import 'owner_router.dart';

class OwnerApp extends StatelessWidget {
  const OwnerApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(
      title: AppConfig.appName,
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: StorePilotColors.brandTeal),
        useMaterial3: true,
      ),
      darkTheme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: StorePilotColors.brandTeal,
          brightness: Brightness.dark,
        ),
        useMaterial3: true,
      ),
      routerConfig: buildOwnerRouter(),
    );
  }
}
