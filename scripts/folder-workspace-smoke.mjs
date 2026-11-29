import { _electron as electron } from 'playwright-core'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import { closeDesktopFixture, restoreDesktopFixture } from './desktop-fixture.mjs'

const root = path.resolve('.')
const packaged = process.argv.includes('--packaged')
const allocatedTemp = await fs.mkdtemp(path.join(os.tmpdir(), 'slipsmd-folder-watch-'))
let application
try {
  const temp = await fs.realpath(allocatedTemp)
  const work = path.join(temp, 'Workspace')
  const source = path.join(work, 'Source')
  const other = path.join(temp, 'Other')
  const target = path.join(work, 'Target')
  await fs.mkdir(source, { recursive: true })
  await fs.mkdir(other)
  await fs.writeFile(path.join(work, 'Home.md'), '# Home\n')
  await fs.writeFile(path.join(source, 'Note.md'), '# Note\n')
  await fs.writeFile(path.join(other, 'Other.md'), '# Other\n')
  const env = {
    ...process.env,
    SLIPSMD_USER_DATA: path.join(temp, 'profile'),
    SLIPSMD_WORKSPACE: work,
    SLIPSMD_OPEN_FILE: path.join(work, 'Home.md'),
  }
  delete env.ELECTRON_RUN_AS_NODE
  application = await electron.launch({
    executablePath: path.join(
      root,
      packaged ? 'dist' : 'node_modules/electron/dist',
      packaged
        ? process.platform === 'win32'
          ? 'win-unpacked/slipsmd.exe'
          : 'linux-unpacked/slipsmd'
        : process.platform === 'win32'
          ? 'electron.exe'
          : 'electron',
    ),
    args: ['--no-sandbox', ...(packaged ? [] : [root])],
    env,
    timeout: 60000,
  })
  const page = await application.firstWindow()
  await page.waitForSelector('.primary-document .cm-editor')
  const [second] = await Promise.all([
    application.waitForEvent('window'),
    page.getByRole('button', { name: '新建独立窗口', exact: true }).click(),
  ])
  await second.waitForSelector('.file-tree')
  async function chooseFolder(folder) {
    await application.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, folder)
    await second.getByRole('button', { name: '打开文件夹', exact: true }).first().click()
  }
  await chooseFolder(source)
  await second.waitForFunction(
    (root) => document.querySelector('.sidebar > .workspace-heading > span')?.title === root,
    source,
  )

  await application.evaluate(({ app }) => {
    const require = process
      .getBuiltinModule('node:module')
      .createRequire(app.getAppPath() + '/package.json')
    const prototype = require('chokidar').FSWatcher.prototype
    const close = prototype.close
    const add = prototype.add
    const on = prototype.on
    let release
    const gate = new Promise((resolve) => (release = resolve))
    const fixture = { entered: false, release, records: [], failRoot: undefined }
    prototype.add = function (paths, ...args) {
      this.__fixtureRoot ??= Array.isArray(paths) ? paths[0] : paths
      return add.call(this, paths, ...args)
    }
    prototype.on = function (event, ...args) {
      if (event === 'all') {
        fixture.records.push(this)
        if (this.__fixtureRoot === fixture.failRoot)
          queueMicrotask(() =>
            this.emit(
              'error',
              Object.assign(new Error('Fixture async watcher permission denied'), {
                code: 'EACCES',
              }),
            ),
          )
      }
      return on.call(this, event, ...args)
    }
    prototype.close = async function (...args) {
      if (!fixture.entered) {
        fixture.entered = true
        await gate
      }
      return close.apply(this, args)
    }
    fixture.restore = () => {
      release()
      prototype.close = close
      prototype.add = add
      prototype.on = on
    }
    globalThis.__workspaceGate = fixture
  })

  const moving = page.evaluate((source) => window.slipsmd.moveFolder(source, 'Target'), source)
  await application.evaluate(async () => {
    const deadline = Date.now() + 10000
    while (!globalThis.__workspaceGate.entered) {
      if (Date.now() > deadline) throw new Error('Watcher close gate missing')
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  })
  await chooseFolder(other)
  // The root switch is queued behind the complete directory move.
  await application.evaluate(() => globalThis.__workspaceGate.release())
  await moving
  await second.waitForFunction(
    (root) => document.querySelector('.sidebar > .workspace-heading > span')?.title === root,
    other,
  )
  const active = await application.evaluate(
    (_, parent) =>
      globalThis.__workspaceGate.records
        .filter((watcher) => !watcher.closed && watcher.__fixtureRoot !== parent)
        .map((watcher) => watcher.__fixtureRoot),
    work,
  )
  assert.deepEqual(
    active,
    [other],
    'No target watcher may replace or leak beside the newly selected root',
  )
  assert.equal((await second.evaluate(() => window.slipsmd.refreshWorkspace())).root, other)
  console.log(
    'PASS: a workspace switch waits for directory post-state; only its chosen watcher remains',
  )

  // Windows releases related parent handles too; that legitimate workspace
  // must resume watching while the second window chooses its own root.
  await page.bringToFront()
  await fs.writeFile(path.join(work, 'Home.md'), '# Home\n\nParent watcher remains active.\n')
  await page.waitForFunction(() =>
    document
      .querySelector('.primary-document .cm-content')
      ?.textContent?.includes('Parent watcher remains active.'),
  )
  await second.bringToFront()
  await chooseFolder(target)
  await second.waitForFunction(
    (root) => document.querySelector('.sidebar > .workspace-heading > span')?.title === root,
    target,
  )
  const renamed = path.join(work, 'Renamed')
  await page.evaluate((source) => window.slipsmd.moveFolder(source, 'Renamed'), target)
  await application.evaluate((_, root) => {
    const watcher = globalThis.__workspaceGate.records.findLast(
      (watcher) => !watcher.closed && watcher.__fixtureRoot === root,
    )
    if (!watcher) throw new Error('Moved workspace watcher missing')
    watcher.emit(
      'error',
      Object.assign(new Error('Fixture late watcher failure'), { code: 'ENOSPC' }),
    )
  }, renamed)
  await second.waitForFunction(() =>
    document.body.textContent?.includes('文件夹已移动，但文件监听失败'),
  )
  const lateWatcherClosed = await application.evaluate(async (_, root) => {
    const deadline = Date.now() + 3000
    while (
      globalThis.__workspaceGate.records.some(
        (watcher) => !watcher.closed && watcher.__fixtureRoot === root,
      )
    ) {
      if (Date.now() > deadline) return false
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return true
  }, renamed)
  assert.equal(
    lateWatcherClosed,
    true,
    'A failed ready watcher must close before another operation',
  )
  assert.equal((await second.evaluate(() => window.slipsmd.refreshWorkspace())).root, renamed)

  const failed = path.join(work, 'FailedWatch')
  await application.evaluate((_, root) => {
    globalThis.__workspaceGate.failRoot = root
  }, failed)
  const result = await page.evaluate(
    (source) => window.slipsmd.moveFolder(source, 'FailedWatch'),
    renamed,
  )
  assert.ok(
    result.warning?.includes('文件夹已移动'),
    'An initialization error must return an accurate post-move warning',
  )
  assert.equal((await second.evaluate(() => window.slipsmd.refreshWorkspace())).root, failed)
  assert.equal(await fs.readFile(path.join(failed, 'Note.md'), 'utf8'), '# Note\n')
  const stillActive = await application.evaluate(
    (_, parent) =>
      globalThis.__workspaceGate.records
        .filter((watcher) => !watcher.closed && watcher.__fixtureRoot !== parent)
        .map((watcher) => watcher.__fixtureRoot),
    work,
  )
  assert.deepEqual(stillActive, [], 'Failed watcher must be closed')
  console.log(
    'PASS: early and late asynchronous watcher failures report the completed move and preserve paths/data',
  )
} catch (error) {
  // Preserve the original assertion if teardown also fails.
  console.error('Desktop assertion failed:', error)
  throw error
} finally {
  await restoreDesktopFixture(application, () => globalThis.__workspaceGate?.restore())
  await closeDesktopFixture(application, allocatedTemp)
}
