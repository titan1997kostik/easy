'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeFirebaseExport,
  findMissingRoots,
  summarizeFirebaseExport
} = require('../scripts/lib/firebase-export');

test('sanitizer removes plaintext password fields and requires reset', () => {
  const source = {
    users_data: {
      user_a: { username: 'not-printed', password: 'secret', role: 'admin' },
      user_b: { username: 'another', role: 'seller' }
    },
    sales_data: { sale_a: { price: 100 } }
  };

  const result = sanitizeFirebaseExport(source);
  assert.equal(result.removedPasswordFields, 1);
  assert.equal(Object.hasOwn(result.sanitized.users_data.user_a, 'password'), false);
  assert.equal(result.sanitized.users_data.user_a.passwordResetRequired, true);
  assert.equal(source.users_data.user_a.password, 'secret');
  assert.equal(result.sanitized.sales_data.sale_a.price, 100);
});

test('missing roots are reported without inspecting record values', () => {
  const source = { users_data: {}, stores_data: {} };
  assert.deepEqual(findMissingRoots(source, ['users_data', 'stores_data', 'stock_products_data']), ['stock_products_data']);
});

test('summary includes only root metadata and counts', () => {
  const report = summarizeFirebaseExport({
    users_data: { user_a: { password: 'do-not-print' } },
    sales_data: { sale_a: {}, sale_b: {} }
  });
  assert.deepEqual(report.users_data, { topLevelEntries: 1, valueType: 'object' });
  assert.deepEqual(report.sales_data, { topLevelEntries: 2, valueType: 'object' });
  assert.equal(JSON.stringify(report).includes('do-not-print'), false);
});

test('staging entries preserve Firebase source keys', () => {
  const { toStagingEntries } = require('../scripts/lib/firebase-export');
  assert.deepEqual(
    toStagingEntries({ store_a: { name: 'A' }, store_b: { name: 'B' } }),
    [['store_a', { name: 'A' }], ['store_b', { name: 'B' }]]
  );
  assert.deepEqual(toStagingEntries([]), []);
  assert.deepEqual(toStagingEntries(null), [['__root__', null]]);
});
