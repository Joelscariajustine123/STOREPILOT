import 'package:material_ui/material_ui.dart';
import '../theme/storepilot_colors.dart';

/// Shown while the cached session is being restored at start-up.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [StorePilotColors.brandNavy, StorePilotColors.brandTeal],
          ),
        ),
        child: Center(child: CircularProgressIndicator(color: Colors.white)),
      ),
    );
  }
}
