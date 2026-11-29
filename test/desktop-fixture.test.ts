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
  it.skipIf(process.platform !== 'win32')(
    'terminates the complete fixture process tree on Windows',
    async () => {
      const code = `
      import fs from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
      import {spawn} from 'node:child_process'; import {once} from 'node:events'; import assert from 'node:assert/strict';
      import {closeDesktopFixture} from ${JSON.stringify(fixtureModule)};
      const root=await fs.mkdtemp(path.join(os.tmpdir(),'slipsmd-shutdown-tree-'));
      const parentCode="const {spawn}=require('node:child_process');const leaf=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(leaf.pid);setInterval(()=>{},1000)";
      const child=spawn(process.execPath,['-e',parentCode],{stdio:['ignore','pipe','pipe']});
      const [data]=await once(child.stdout,'data'); const leaf=Number(String(data).trim());
      assert.ok(Number.isInteger(leaf)&&leaf>0);process.kill(leaf,0);
      await closeDesktopFixture({process:()=>child,close:async()=>{throw new Error('injected close failure')}},root);
      const deadline=Date.now()+5000;let gone=false;
      while(Date.now()<deadline){try{process.kill(leaf,0)}catch(e){assert.equal(e.code,'ESRCH');gone=true;break}await new Promise(r=>setTimeout(r,20))}
      assert.ok(gone,'The fixture descendant must exit before cleanup completes');
      await assert.rejects(fs.stat(root),{code:'ENOENT'});
    `
      await expect(
        execute(process.execPath, ['--input-type=module', '-e', code], { timeout: 20000 }),
      ).resolves.toBeDefined()
    },
    25000,
  )
  it('continues to process shutdown when debugger restoration never responds', async () => {
    const code = `
      import fs from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
      import {spawn} from 'node:child_process'; import assert from 'node:assert/strict';
      import {closeDesktopFixture,restoreDesktopFixture} from ${JSON.stringify(fixtureModule)};
      const root=await fs.mkdtemp(path.join(os.tmpdir(),'slipsmd-restore-timeout-'));
      const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)']);
      const app={process:()=>child,evaluate:()=>new Promise(()=>{}),close:async()=>{throw new Error('force fixture shutdown')}};
      await restoreDesktopFixture(app,()=>{},50);
      await closeDesktopFixture(app,root);
      assert.ok(child.exitCode!==null||child.signalCode!==null);
      await assert.rejects(fs.stat(root),{code:'ENOENT'});
    `
    await expect(
      execute(process.execPath, ['--input-type=module', '-e', code], { timeout: 10000 }),
    ).resolves.toBeDefined()
  }, 15000)
})
