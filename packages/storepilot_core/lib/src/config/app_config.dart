/// Compile-time application configuration.
///
/// Values are injected with `--dart-define` at build time, for example:
/// `flutter run --dart-define=API_BASE_URL=http://localhost:4000`
/// No secrets belong here: this configuration ships inside the application binary.
class AppConfig {
  const AppConfig._();

  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://localhost:4000',
  );

  static const String appName = 'StorePilot';
  static const String companyName = 'Veinbit Software Solutions LLP';
}
