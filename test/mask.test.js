import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskText } from '../src/safety/mask.js';

test('mask: a bare number in a JSON value is masked as a string, so the JSON stays valid', () => {
  const cases = {
    '{"p":9876543210}': '{"p":"[phone hidden]"}',
    '{"ids":[1,9876543210,2]}': '{"ids":[1,"[phone hidden]",2]}',
    '{"c":4111111111111111}': '{"c":"[card hidden, ends 1111]"}',
    '{"note":"x:9876543210,"}': '{"note":"x:[phone hidden],"}',
    'Phone: 9876543210, ok': 'Phone: [phone hidden], ok',
  };
  for (const [input, expected] of Object.entries(cases)) {
    assert.equal(maskText(input), expected, input);
  }
});
