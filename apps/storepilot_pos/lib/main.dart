import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'app/pos_app.dart';

/// Entry point: StorePilot POS (Windows desktop).
void main() {
  runApp(const ProviderScope(child: PosApp()));
}
