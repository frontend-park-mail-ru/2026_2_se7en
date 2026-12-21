import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { publicArt } from './publicArt.js';
import { test } from 'node:test';
import { tmpdir } from 'node:os';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';

test('public image URLs identify the emitted bytes; unrelated images stay cached', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'svyaz-art-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  for (const dir of ['design-assets', 'pictures', 'uploads']) await mkdir(join(root, dir));
  for (const name of ['design-assets/a.svg', 'pictures/b.svg', 'uploads/private.svg'])
    await writeFile(join(root, name), '<svg width="2" height="2"/>');
  const build = async () => {
    const files = [];
    const plugin = publicArt();
    plugin.configResolved({ publicDir: root, command: 'build' });
    await plugin.buildStart.call({ addWatchFile() {}, emitFile: (file) => files.push(file) });
    assert.equal(files.length, 2);
    for (const { fileName, source } of files) {
      const expected = createHash('sha256').update(source).digest('hex').slice(0, 8);
      assert.ok(fileName.endsWith('-' + expected + '.svg'));
    }
    const url = (filename) =>
      plugin.config().experimental.renderBuiltUrl(filename, { type: 'public' });
    assert.equal(url('uploads/private.svg'), undefined);
    assert.equal(url('sw.js'), undefined);
    return [url('design-assets/a.svg'), url('pictures/b.svg')];
  };
  const old = await build();
  await writeFile(join(root, 'design-assets/a.svg'), '<svg width="4" height="4"/>');
  const next = await build();
  assert.notEqual(next[0], old[0]);
  assert.equal(next[1], old[1]);
});
