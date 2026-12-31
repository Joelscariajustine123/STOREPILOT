import 'package:flutter_test/flutter_test.dart';
import 'package:storepilot_pos/src/data/local/pos_database.dart';

void main() {
  test('local schema version is 3 and every table opens empty', () async {
    final db = PosDatabase.inMemory();
    addTearDown(db.close);

    expect(db.schemaVersion, 3);
    expect(await db.select(db.syncStates).get(), isEmpty);
    expect(await db.productDao.countProducts(), 0);
    expect(await db.outboxDao.pending(), isEmpty);
    expect(await db.salesDao.watchRecent().first, isEmpty);
  });
}
