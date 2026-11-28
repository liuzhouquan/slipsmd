import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { watch, type FSWatcher } from 'chokidar'
import { waitForWatcherReady } from '../src/main/workspace-watcher'

let root: string, watcher: FSWatcher | undefined
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'slipsmd-watcher-'))
})
afterEach(async () => {
  await watcher?.close()
  await fs.chmod(path.join(root, 'Blocked'), 0o700).catch(() => {})
  await fs.rm(root, { recursive: true, force: true })
})

describe('workspace watcher readiness', () => {
  it('waits for a healthy real watcher to finish its initial scan', async () => {
    await fs.writeFile(path.join(root, 'Note.md'), '# Note\n')
    watcher = watch(root, { ignoreInitial: true })
    await expect(
      waitForWatcherReady(watcher, new AbortController().signal),
    ).resolves.toBeUndefined()
  })
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'surfaces real asynchronous EACCES before reporting success',
    async () => {
      const blocked = path.join(root, 'Blocked')
      await fs.mkdir(blocked)
      await fs.chmod(blocked, 0)
      watcher = watch(blocked, { ignoreInitial: true })
      await expect(
        waitForWatcherReady(watcher, new AbortController().signal),
      ).rejects.toMatchObject({ code: 'EACCES' })
    },
  )
  it('closes an initializing watcher when its window has already closed', async () => {
    watcher = watch(root, { ignoreInitial: true })
    const abort = new AbortController()
    abort.abort()
    await expect(waitForWatcherReady(watcher, abort.signal)).rejects.toThrow('已关闭')
  })
})
