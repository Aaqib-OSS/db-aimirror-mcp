import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewMigration } from '../src/toolkit/operations.js';

test('check_migration finds destructive statements inside DO $$ blocks', () => {
  const r = reviewMigration('DO $$ BEGIN DROP TABLE orders; END $$');
  assert.ok(r.findings.some((f) => f.level === 'danger' && /Deletes the table/i.test(f.problem)));
  assert.ok(r.statements[r.findings[0].statement - 1].toLowerCase().startsWith('drop table orders'));
});

test('check_migration handles tagged dollar quotes, LANGUAGE plpgsql, and single-quoted DO blocks', () => {
  const tagged = reviewMigration('DO $mig$ BEGIN TRUNCATE users CASCADE; END $mig$;');
  assert.ok(tagged.findings.some((f) => f.level === 'danger' && /Deletes every row/i.test(f.problem)));

  const langBefore = reviewMigration('DO LANGUAGE plpgsql $$ BEGIN DELETE FROM orders; END $$;');
  assert.ok(langBefore.findings.some((f) => f.level === 'danger' && /WHERE/i.test(f.problem)));

  const langAfter = reviewMigration('DO $$ BEGIN DROP TABLE orders; END $$ LANGUAGE plpgsql;');
  assert.ok(langAfter.findings.some((f) => f.level === 'danger' && /Deletes the table/i.test(f.problem)));

  const singleQuoted = reviewMigration("DO 'BEGIN DELETE FROM orders WHERE note = ''x''; DROP TABLE orders; END';");
  assert.ok(singleQuoted.findings.some((f) => f.level === 'danger' && /Deletes the table/i.test(f.problem)));
});

test('check_migration unwraps PL/pgSQL control structures and triggers lock_timeout info', () => {
  const ifBlock = reviewMigration('DO $$ DECLARE x int := 1; BEGIN IF x > 0 THEN DROP TABLE orders; END IF; END $$;');
  assert.ok(ifBlock.findings.some((f) => f.level === 'danger' && /Deletes the table/i.test(f.problem)));

  const loopAlter = reviewMigration('DO $$ BEGIN FOR r IN SELECT 1 LOOP ALTER TABLE orders DROP COLUMN note; END LOOP; END $$;');
  assert.ok(loopAlter.findings.some((f) => f.level === 'danger' && /Deletes the column/i.test(f.problem)));
  assert.ok(loopAlter.findings.some((f) => f.statement === 0 && /lock_timeout/i.test(f.problem)));

  const excBlock = reviewMigration('DO $$ BEGIN NULL; EXCEPTION WHEN others THEN TRUNCATE orders; END $$;');
  assert.ok(excBlock.findings.some((f) => f.level === 'danger' && /Deletes every row/i.test(f.problem)));

  const labeled = reviewMigration('DO $$ <<lbl>> BEGIN CREATE INDEX idx_orders_id ON orders (id); END $$;');
  assert.ok(labeled.findings.some((f) => f.level === 'warning' && /Blocks writes/i.test(f.problem)));
});

test('check_migration warns on non-PL/pgSQL DO blocks that cannot be scanned', () => {
  const r = reviewMigration('DO LANGUAGE plpython3u $$ plpy.execute("DROP TABLE orders") $$;');
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].level, 'warning');
  assert.match(r.findings[0].problem, /plpython3u/i);
});

test('check_migration does not report function bodies, comments, or string literals as executed', () => {
  const fn = reviewMigration('CREATE FUNCTION f() RETURNS void AS $$ BEGIN DROP TABLE orders; END $$ LANGUAGE plpgsql;');
  assert.equal(fn.findings.length, 0);

  const proc = reviewMigration('CREATE OR REPLACE PROCEDURE p() LANGUAGE plpgsql AS $body$ BEGIN TRUNCATE orders; END $body$;');
  assert.equal(proc.findings.length, 0);

  const literals = reviewMigration("SELECT $$ DROP TABLE orders $$; INSERT INTO notes VALUES ('DROP TABLE orders');");
  assert.equal(literals.findings.length, 0);

  const insideComments = reviewMigration(`
    DO $$
    BEGIN
      -- DROP TABLE orders;
      /* TRUNCATE orders; /* nested */ */
      RAISE NOTICE 'DROP TABLE orders';
    END $$;
  `);
  assert.equal(insideComments.findings.length, 0);

  const nestedFn = reviewMigration(`
    DO $$
    BEGIN
      CREATE FUNCTION inner_fn() RETURNS void AS $f$
      BEGIN
        DROP TABLE orders;
      END $f$ LANGUAGE plpgsql;
    END $$;
  `);
  assert.equal(nestedFn.findings.length, 0);
});

test('check_migration combines top-level and DO block statements with valid indices', () => {
  const r = reviewMigration(`
    CREATE INDEX idx_a ON orders (id);
    DO $$ BEGIN DROP TABLE old_orders; END $$;
  `);
  const indexFinding = r.findings.find((f) => /Blocks writes/i.test(f.problem));
  const dropFinding = r.findings.find((f) => /Deletes the table/i.test(f.problem));
  assert.ok(indexFinding);
  assert.ok(dropFinding);
  assert.ok(r.statements[indexFinding.statement - 1].toLowerCase().startsWith('create index idx_a'));
  assert.ok(r.statements[dropFinding.statement - 1].toLowerCase().startsWith('drop table old_orders'));
});

test('check_migration reads backslash escapes in E strings, and does not miss what follows', () => {
  const after = reviewMigration("SELECT E'it\\'s; ok'; DROP TABLE orders;");
  assert.ok(after.findings.some((f) => /Deletes the table/i.test(f.problem)));
  assert.equal(reviewMigration("SELECT E'it\\'; DROP TABLE orders; --';").findings.length, 0);
  assert.ok(reviewMigration("SELECT 'C:\\'; DROP TABLE orders;").findings.length > 0);
});
