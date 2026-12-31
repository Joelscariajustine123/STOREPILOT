/// Typed failures returned by repositories. UI code maps these to messages;
/// raw exceptions never leave the data layer.
sealed class Failure {
  const Failure(this.message, {this.code});

  /// Safe, user-presentable message (never contains secrets or stack traces).
  final String message;

  /// Machine-readable code from the API, when available (e.g. ACCOUNT_LOCKED).
  final String? code;

  @override
  String toString() => '$runtimeType(${code ?? '-'}): $message';
}

final class NetworkFailure extends Failure {
  const NetworkFailure({String? message})
      : super(message ?? 'Cannot reach the server. Check the connection and try again.');
}

final class UnauthorizedFailure extends Failure {
  const UnauthorizedFailure({String? message, super.code})
      : super(message ?? 'Your session has ended. Please sign in again.');
}

final class ForbiddenFailure extends Failure {
  const ForbiddenFailure({String? message, super.code})
      : super(message ?? 'You do not have permission to do this.');
}

final class NotFoundFailure extends Failure {
  const NotFoundFailure({String? message, super.code}) : super(message ?? 'Not found.');
}

final class ValidationFailure extends Failure {
  const ValidationFailure(super.message, {super.code, this.fields = const {}});

  /// Field-level messages keyed by field path, when the server provides them.
  final Map<String, String> fields;
}

final class ConflictFailure extends Failure {
  const ConflictFailure(super.message, {super.code});
}

final class LockedFailure extends Failure {
  const LockedFailure(super.message, {super.code});
}

final class ServerFailure extends Failure {
  const ServerFailure({String? message, super.code})
      : super(message ?? 'Something went wrong on the server. Please try again.');
}
