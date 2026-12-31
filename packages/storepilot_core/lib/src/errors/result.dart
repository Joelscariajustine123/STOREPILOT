import 'failure.dart';

/// Explicit success-or-failure value returned by repositories and use cases.
sealed class Result<T> {
  const Result();

  bool get isOk => this is Ok<T>;

  R fold<R>(R Function(T value) onOk, R Function(Failure failure) onErr) => switch (this) {
        Ok<T>(:final value) => onOk(value),
        Err<T>(:final failure) => onErr(failure),
      };

  Result<R> map<R>(R Function(T value) transform) => switch (this) {
        Ok<T>(:final value) => Ok(transform(value)),
        Err<T>(:final failure) => Err(failure),
      };
}

final class Ok<T> extends Result<T> {
  const Ok(this.value);
  final T value;
}

final class Err<T> extends Result<T> {
  const Err(this.failure);
  final Failure failure;
}
