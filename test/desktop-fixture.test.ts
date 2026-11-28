import { describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const execute = promisify(execFile)
const fixtureModule = pathToFileURL(path.resolve('scripts/desktop-fixture.mjs')).href

describe('desktop fixture shutdown', () => {
  it('waits for a real child to exit before deleting its temporary directory after close fails', async () => {
    const code = `
      import fs from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
      import {spawn} from 'node:child_process'; import assert from 'node:assert/strict';
      import {closeDesktopFixture} from ${JSON.stringify(fixtureModule)};
      const root=await fs.mkdtemp(path.join(os.tmpdir(),'slipsmd-shutdown-'));
      const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)']);
      await closeDesktopFixture({process:()=>child,close:async()=>{throw new Error('injected close failure')}},root);
      assert.ok(child.exitCode!==null||child.signalCode!==null);
      await assert.rejects(fs.stat(root),{code:'ENOENT'});
    `
    await expect(
      execute(process.execPath, ['--input-type=module', '-e', code]),
    ).resolves.toBeDefined()
  })
  it('cleans an initialized directory when no Electron process was launched', async () => {
    const code = `
      import fs from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
      import {closeDesktopFixture} from ${JSON.stringify(fixtureModule)};
      const root=await fs.mkdtemp(path.join(os.tmpdir(),'slipsmd-init-failure-'));
      try { await fs.mkdir(path.join(root,'Workspace')); throw new Error('injected initialization failure'); }
      catch { await closeDesktopFixture(undefined,root); }
      await assert.rejects(fs.stat(root),{code:'ENOENT'});
    `
    await expect(
      execute(process.execPath, ['--input-type=module', '-e', code]),
    ).resolves.toBeDefined()
  })
})
