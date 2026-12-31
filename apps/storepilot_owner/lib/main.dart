import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'app/owner_app.dart';

/// Entry point: StorePilot Owner (Android and iOS).
void main() {
  runApp(const ProviderScope(child: OwnerApp()));
}
