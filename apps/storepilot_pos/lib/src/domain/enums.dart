/// Lifecycle of a queued transaction. Mirrors the server-side sync states.
///
/// pending -> processing -> synced
///                      \-> failed -> pending (retry)
///                      \-> requiresReview -> pending (after manual correction)
enum OutboxStatus {
  pending,
  processing,
  synced,
  failed,
  requiresReview;

  bool canTransitionTo(OutboxStatus next) => switch (this) {
        OutboxStatus.pending => next == OutboxStatus.processing,
        OutboxStatus.processing =>
          next == OutboxStatus.synced || next == OutboxStatus.failed || next == OutboxStatus.requiresReview,
        OutboxStatus.failed => next == OutboxStatus.pending,
        OutboxStatus.requiresReview => next == OutboxStatus.pending,
        OutboxStatus.synced => false,
      };

  /// True while the record still has to reach the server.
  bool get isOpen => this != OutboxStatus.synced;
}

enum SaleStatus { held, completed, cancelled }

enum PaymentMethod { cash, upi, card, credit }

/// Manual stock changes. Mirrors the API's StockMovementType values.
enum StockAdjustmentType {
  opening,
  adjustment,
  damage;

  /// Value sent to the API.
  String get apiValue => name.toUpperCase();
}
