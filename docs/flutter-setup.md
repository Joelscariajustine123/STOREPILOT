# Flutter setup

Requirements: Flutter stable (3.27+), Dart 3.6+. For the POS: Windows 10/11 with
Visual Studio "Desktop development with C++" workload.

```bash
cd packages/storepilot_core && flutter pub get
cd ../../apps/storepilot_pos && flutter pub get
cd ../storepilot_owner && flutter pub get
```

Platform folders are generated per app (they are committed once created):

```bash
cd apps/storepilot_pos   && flutter create --platforms=windows --project-name storepilot_pos .
cd apps/storepilot_owner && flutter create --platforms=android,ios --project-name storepilot_owner .
```

Run against a local backend:

```bash
flutter run -d windows --dart-define=API_BASE_URL=http://localhost:4000
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:4000   # Android emulator
```

Quality gates (same as CI):

```bash
flutter analyze --fatal-infos
flutter test
```

Code generation (Freezed, JSON, Riverpod, Drift) from Phase 4:

```bash
dart run build_runner build --delete-conflicting-outputs
```
