import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from '../src/tools/query.js';

// Captures the tools that register() adds, so they can be called without a database.
const tools = {};
register({ tool: (name, _desc, _schema, handler) => { tools[name] = handler; } }, {
  query: async () => ({
    command: 'SELECT',
    rowCount: 1,
    rows: [{ id: 1, picture: Buffer.from([1, 2, 3]) }],
    fields: [{ name: 'id', dataTypeID: 23 }, { name: 'picture', dataTypeID: 17 }],
  }),
});

test('binary data shows its size instead of a list of bytes, in query, CSV and sample_rows', async () => {
  const json = JSON.parse((await tools.query({ sql: 'SELECT * FROM t' })).content[0].text);
  assert.deepEqual(json.rows, [{ id: 1, picture: '(3 bytes)' }]);
  const csv = (await tools.query({ sql: 'SELECT * FROM t', format: 'csv' })).content[0].text;
  assert.equal(csv, 'id,picture\n1,(3 bytes)');
  const sample = JSON.parse((await tools.sample_rows({ schema: 'public', table: 't', limit: 1 })).content[0].text);
  assert.deepEqual(sample.rows, [{ id: 1, picture: '(3 bytes)' }]);
});
