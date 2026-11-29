import { _electron as electron } from 'playwright-core'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import { closeDesktopFixture, restoreDesktopFixture } from './desktop-fixture.mjs'

const root = path.resolve('.')
const packaged = process.argv.includes('--packaged')
const allocatedTemp = await fs.mkdtemp(path.join(os.tmpdir(), 'slipsmd-folder-relocation-'))
let application
try {
  const temp = await fs.realpath(allocatedTemp)
  const work = path.join(temp, 'Workspace')
  const drafts = path.join(work, '写作', '草稿')
  const archive = path.join(work, '归档')
  const existing = path.join(work, '已有')

  const home = path.join(work, 'Home.md')
  const noteA = path.join(drafts, 'NoteA.md')
  const originalBytes = Buffer.from(
    '\uFEFF# Note A\r\n\r\n[Home](../../Home.md)\r\n\r\n[Closed](Closed.md) · [Other](Other.md)\r\n',
  )
  const initialize = async () => {
    await fs.mkdir(drafts, { recursive: true })
    await fs.mkdir(archive, { recursive: true })
    await fs.mkdir(existing, { recursive: true })
    await fs.writeFile(home, '# Home\n\n[NoteA](写作/草稿/NoteA.md)\n')
    await fs.writeFile(noteA, originalBytes)
    await fs.writeFile(
      path.join(drafts, 'Closed.md'),
      '# Closed\n\n' +
        Array.from({ length: 100 }, (_, i) => `Closed paragraph ${i}: remember this place.`).join(
          '\n\n',
        ),
    )
    await fs.writeFile(path.join(drafts, 'Other.md'), '# Other\n')
    await fs.writeFile(path.join(drafts, 'OwnerCloses.md'), '# OwnerCloses\n')
    await fs.mkdir(sub)
    await fs.writeFile(path.join(sub, 'SubNote.md'), '# SubNote\n\n[Home](Home.md)\n')
    await fs.writeFile(path.join(sub, 'Home.md'), '# SubHome\n')
  }
  const sub = path.join(drafts, 'Sub')

  const env = {
    ...process.env,
    SLIPSMD_USER_DATA: path.join(temp, 'profile'),
    SLIPSMD_WORKSPACE: work,
    SLIPSMD_OPEN_FILE: noteA,
  }
  delete env.ELECTRON_RUN_AS_NODE

  const launchArgs = ['--no-sandbox', ...(packaged ? [] : [root])]
  const executablePath = path.join(
    root,
    packaged ? 'dist' : 'node_modules/electron/dist',
    packaged
      ? process.platform === 'win32'
        ? 'win-unpacked/slipsmd.exe'
        : 'linux-unpacked/slipsmd'
      : process.platform === 'win32'
        ? 'electron.exe'
        : 'electron',
  )

  const errors = []

  async function launchApp(openFile = noteA) {
    const app = await electron.launch({
      executablePath,
      args: launchArgs,
      env: { ...env, SLIPSMD_OPEN_FILE: openFile },
      timeout: 60000,
    })
    return app
  }

  async function holdMoveAndLateStage(expectedOldPath, expectedPath, failStage = false) {
    await application.evaluate(
      async ({ ipcMain }, { recovery, expectedOldPath, expectedPath, failStage }) => {
        const fs = process.getBuiltinModule('node:fs/promises')
        const readdir = fs.readdir
        const handlers = ipcMain._invokeHandlers
        const channel = 'slipsmd:stageDocument'
        const stage = handlers.get(channel)
        if (typeof stage !== 'function') throw new Error('Stage handler missing')
        const race = {
          expectedOldPath,
          expectedPath,
          moveEntered: false,
          stageEntered: false,
          oldStageEntered: false,
          oldStageRejected: false,
          releaseMove: undefined,
          releaseStage: undefined,
          releaseOldStage: undefined,
        }
        const moveGate = new Promise((resolve) => (race.releaseMove = resolve))
        const stageGate = new Promise((resolve) => (race.releaseStage = resolve))
        const oldStageGate = new Promise((resolve) => (race.releaseOldStage = resolve))
        fs.readdir = async (candidate, ...args) => {
          if (candidate === recovery && !race.moveEntered) {
            race.moveEntered = true
            await moveGate
          }
          return readdir(candidate, ...args)
        }
        handlers.set(channel, async (event, candidate, ...args) => {
          if (candidate === expectedOldPath) {
            // Deliberately deliver the old request after the move, before granting
            // its path. It must not hold a Windows path handle across the rename.
            race.oldStageEntered = true
            await oldStageGate
            try {
              const result = await stage(event, candidate, ...args)
              race.oldStageRejected = result?.ok === false
              race.oldStageError = result?.error
              return result
            } catch (error) {
              race.oldStageRejected = true
              race.oldStageError = error.message
              throw error
            }
          }
          // The original IPC path identifies the new-pane handoff, even when
          // Windows realpath resolves an older request to the moved destination.
          if (candidate === expectedPath) {
            race.stageEntered = true
            await stageGate
            if (failStage)
              throw Object.assign(new Error('Late-stage test: permission denied'), {
                code: 'EACCES',
              })
          }
          return stage(event, candidate, ...args)
        })
        race.restore = () => {
          race.releaseMove()
          race.releaseStage()
          race.releaseOldStage()
          fs.readdir = readdir
          handlers.set(channel, stage)
        }
        globalThis.__folderRace = race
      },
      { recovery: path.join(temp, 'profile', 'drafts'), expectedOldPath, expectedPath, failStage },
    )
  }
  async function waitForGate(flag) {
    try {
      await application.evaluate(async (_, flag) => {
        const deadline = Date.now() + 10000
        while (!globalThis.__folderRace[flag]) {
          if (Date.now() > deadline) throw new Error('Missing folder race gate: ' + flag)
          await new Promise((resolve) => setTimeout(resolve, 10))
        }
      }, flag)
    } catch (error) {
      console.error(
        'Move gate dialog state:',
        await page.evaluate(() => ({
          open: !!document.querySelector('dialog.move-note-dialog[open]'),
          source: document.querySelector('.move-source')?.textContent,
          error: document.querySelector('#move-error')?.textContent,
        })),
      )
      const expected = await application.evaluate(() => globalThis.__folderRace.expectedPath)
      console.error(
        'Move destination state:',
        expected,
        await fs.stat(path.dirname(path.dirname(expected))).then(
          () => 'exists',
          (e) => e.code,
        ),
      )
      throw error
    }
  }
  async function expectMovedBeforeHandoff() {
    const { expectedOldPath, expectedPath } = await application.evaluate(
      () => globalThis.__folderRace,
    )
    await assert.rejects(fs.stat(path.dirname(path.dirname(expectedOldPath))), { code: 'ENOENT' })
    assert.ok(
      (await fs.stat(expectedPath)).isFile(),
      'The move must succeed before the new-path handoff',
    )
  }
  async function typeLate(page, text) {
    await page.bringToFront()
    await page.locator('.primary-document .cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText(text)
  }
  async function expectDiskText(file, text) {
    const deadline = Date.now() + 10000
    while (!(await fs.readFile(file, 'utf8')).includes(text)) {
      if (Date.now() > deadline) assert.fail('Missing saved text: ' + text)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  }

  await initialize()
  application = await launchApp()
  const page = await application.firstWindow()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('.primary-document .cm-editor')

  // Pin the drafts folder as a shortcut before moving
  await application.evaluate(({ dialog }, folderPath) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folderPath] })
  }, drafts)
  await page.evaluate(() => window.slipsmd.pinLocation('folder'))
  await page.waitForSelector('.pin-list .pin-open')

  // Cache a right-pane note, then release it: history/positions must survive the folder move.
  await page.locator('.primary-document [data-href="Closed.md"]').click()
  await page.waitForSelector('.related-pane .cm-editor')
  await page.locator('.related-pane').getByRole('button', { name: '切换源码模式' }).click()
  await page.locator('.related-pane').evaluate((el) => {
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
    el.scrollTop = 700
  })
  await page.waitForFunction(() => document.querySelector('.related-pane')?.scrollTop > 500)
  await page.locator('.primary-document [data-href="Other.md"]').click()
  await page.waitForFunction(
    () => document.querySelector('.related-pane .document-name')?.textContent === 'Other.md',
  )

  // A second window uses the moved folder itself as its workspace, with a read-only mirror.
  const [second] = await Promise.all([
    application.waitForEvent('window', { timeout: 30000 }),
    page.getByRole('button', { name: '新建独立窗口', exact: true }).click(),
  ])
  second.on('pageerror', (error) => errors.push(error.message))
  await second.waitForSelector('.file-tree')
  await second.getByRole('button', { name: '打开文件夹', exact: true }).first().click()
  await second.waitForFunction(
    () => document.querySelector('.sidebar > .workspace-heading > span')?.textContent === '草稿',
  )
  await second.locator('.file-tree .file-row').filter({ hasText: 'NoteA' }).click()
  await second.waitForSelector('.primary-document .cm-editor')

  // A third window is rooted one level deeper, and owns a separate note/index.
  const [third] = await Promise.all([
    application.waitForEvent('window', { timeout: 30000 }),
    page.getByRole('button', { name: '新建独立窗口', exact: true }).click(),
  ])
  third.on('pageerror', (error) => errors.push(error.message))
  await third.waitForSelector('.file-tree')
  await application.evaluate(({ dialog }, folderPath) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folderPath] })
  }, sub)
  await third.getByRole('button', { name: '打开文件夹', exact: true }).first().click()
  await third.waitForFunction(
    () => document.querySelector('.sidebar > .workspace-heading > span')?.textContent === 'Sub',
  )
  await third.locator('.file-tree .file-row').filter({ hasText: 'SubNote' }).click()
  await third.waitForSelector('.primary-document .cm-editor')
  await third.evaluate((p) => window.slipsmd.links(p), path.join(sub, 'SubNote.md'))

  const [fourth] = await Promise.all([
    application.waitForEvent('window', { timeout: 30000 }),
    page.getByRole('button', { name: '新建独立窗口', exact: true }).click(),
  ])
  fourth.on('pageerror', (error) => errors.push(error.message))
  await fourth.waitForSelector('.file-tree')
  await fourth.getByRole('textbox', { name: '查找笔记', exact: true }).fill('OwnerCloses')
  await fourth.locator('.file-tree .file-row').filter({ hasText: 'OwnerCloses' }).click()
  await fourth.waitForSelector('.primary-document .cm-editor')
  await second.locator('.file-tree .file-row').filter({ hasText: 'OwnerCloses' }).click()
  await second.waitForFunction(() =>
    document.querySelector('.primary-document .document-tools')?.textContent?.includes('只读'),
  )

  // Ensure 写作 is expanded in file tree and click folder rename/move button on 草稿
  await page.bringToFront()
  const parentDir = path.join(work, '写作')
  const isOpen = await page.evaluate(
    (dir) =>
      [...document.querySelectorAll('.file-tree details[data-directory]')].find(
        (el) => el.dataset.directory === dir,
      )?.open === true,
    parentDir,
  )
  if (!isOpen)
    await page.locator(`.file-tree summary[data-path=${JSON.stringify(parentDir)}]`).click()
  const draftsSummary = page.locator(`.file-tree summary[data-path=${JSON.stringify(drafts)}]`)
  await draftsSummary.hover()
  await page.getByRole('button', { name: '重命名或移动文件夹 草稿', exact: true }).click()

  const dialog = page.locator('dialog.move-note-dialog[open]')
  await dialog.waitFor({ state: 'visible' })
  const input = dialog.locator('#move-destination')

  // Attempt moving onto an existing folder: should fail, keep dialog open and preserve input
  await input.fill('已有')
  await dialog.getByRole('button', { name: '保存并移动', exact: true }).click()
  await page.waitForFunction(() =>
    document
      .querySelector('dialog.move-note-dialog[open] #move-error')
      ?.textContent?.includes('目标已存在'),
  )
  const errText = await dialog.locator('#move-error').textContent()
  assert.ok(errText?.includes('目标已存在'), `Expected overwrite protection error, got: ${errText}`)
  assert.equal(await input.inputValue(), '已有')

  // Move to 归档/已整理
  const targetDir = path.join(archive, '已整理')
  const targetNote = path.join(targetDir, 'NoteA.md')
  await holdMoveAndLateStage(
    path.join(sub, 'SubNote.md'),
    path.join(targetDir, 'Sub', 'SubNote.md'),
  )
  await input.fill('归档/已整理')
  await dialog.getByRole('button', { name: '保存并移动', exact: true }).click()
  await waitForGate('moveEntered')
  await typeLate(third, '\nLate text survives the old-path stage failure.\n')
  await waitForGate('oldStageEntered')
  const fourthWindow = await application.browserWindow(fourth)
  await fourthWindow.evaluate((win) => win.destroy())
  await application.evaluate(() => globalThis.__folderRace.releaseMove())
  await waitForGate('stageEntered')
  await expectMovedBeforeHandoff()
  await application.evaluate(() => globalThis.__folderRace.releaseOldStage())
  await waitForGate('oldStageRejected')
  assert.match(
    await application.evaluate(() => globalThis.__folderRace.oldStageError),
    /ENOENT/,
    'The old request must fail at the retired path',
  )
  // Destroying a different Windows window can change foreground/occlusion state.
  await third.bringToFront()
  try {
    await third.waitForSelector('.primary-document .cm-content[contenteditable="false"]')
  } catch (error) {
    console.error(
      'Handoff view state:',
      await third.evaluate(() => ({
        name: document.querySelector('.primary-document .document-name')?.textContent,
        editable: document
          .querySelector('.primary-document .cm-content')
          ?.getAttribute('contenteditable'),
        visibility: document.visibilityState,
        focused: document.hasFocus(),
        status: document.querySelector('.primary-document .save-status')?.textContent,
        error: document.querySelector('.primary-document .error-banner')?.textContent,
        tail: document.querySelector('.primary-document .cm-content')?.textContent?.slice(-240),
      })),
    )
    throw error
  }
  await third.keyboard.press('Control+s')
  assert.ok(
    (await third.locator('.primary-document .cm-content').textContent()).includes(
      'Late text survives',
    ),
  )
  await application.evaluate(() => globalThis.__folderRace.releaseStage())
  await dialog.waitFor({ state: 'hidden' })

  await expectPathMissing(drafts)
  assert.deepEqual(await fs.readFile(targetNote), originalBytes)

  // Verify title, editor, pin, and second window state synced
  await page.waitForFunction(
    (expected) =>
      document.querySelector('.primary-document .document-name')?.textContent === expected,
    'NoteA.md',
  )
  const secondMirror = await second.evaluate((p) => window.slipsmd.readDocument(p), targetNote)
  assert.equal(secondMirror.path, targetNote)
  assert.equal(secondMirror.readOnly, true)
  await second.waitForFunction(
    () =>
      !document.querySelector('.primary-document .document-tools')?.textContent?.includes('只读'),
  )
  await typeLate(second, '\nMirror acquired ownership at the moved path.\n')
  await expectDiskText(
    path.join(targetDir, 'OwnerCloses.md'),
    'Mirror acquired ownership at the moved path.',
  )
  await assert.rejects(
    second.evaluate(
      ({ path, revision }) => window.slipsmd.stageDocument(path, 'Forbidden mirror edit', revision),
      { path: targetNote, revision: secondMirror.revision },
    ),
    /另一个窗口/,
  )
  assert.equal((await second.evaluate(() => window.slipsmd.refreshWorkspace())).root, targetDir)
  await second.waitForFunction(
    (root) => document.querySelector('.sidebar > .workspace-heading > span')?.title === root,
    targetDir,
  )
  const nextSub = path.join(targetDir, 'Sub')
  const nextSubNote = path.join(nextSub, 'SubNote.md')
  await expectDiskText(nextSubNote, 'Late text survives the old-path stage failure.')
  await application.evaluate(() => globalThis.__folderRace.restore())
  await typeLate(third, '\nAutomatic saving still works after handoff.\n')
  await expectDiskText(nextSubNote, 'Automatic saving still works after handoff.')
  assert.equal((await third.evaluate(() => window.slipsmd.refreshWorkspace())).root, nextSub)
  await third.waitForFunction(
    (root) => document.querySelector('.sidebar > .workspace-heading > span')?.title === root,
    nextSub,
  )
  const subLinks = await third.evaluate((p) => window.slipsmd.links(p), nextSubNote)
  assert.equal(subLinks.outgoing[0]?.target, path.join(nextSub, 'Home.md'))
  await fs.writeFile(nextSubNote, '# SubNote\n\nWatcher updated after folder move.\n')
  await third.waitForFunction(() =>
    document
      .querySelector('.primary-document .cm-content')
      ?.textContent?.includes('Watcher updated after folder move.'),
  )

  await page.bringToFront()
  await page.getByRole('button', { name: '上一份关联笔记', exact: true }).click()
  await page.waitForFunction(
    () => document.querySelector('.related-pane .document-name')?.textContent === 'Closed.md',
  )
  assert.equal(await page.locator('.related-pane .source-mode').count(), 1)
  await page.waitForFunction(() => document.querySelector('.related-pane')?.scrollTop > 500)

  const pinText = await page.locator('.pin-list .pin-open').first().textContent()
  assert.ok(pinText?.includes('已整理'), `Expected updated pin label, got: ${pinText}`)

  // A failed new-path draft keeps local text visible; an explicit save can retry it.
  const finalDir = path.join(archive, 'Final')
  await holdMoveAndLateStage(nextSubNote, path.join(finalDir, 'Sub', 'SubNote.md'), true)
  const secondMove = page.evaluate(
    (source) => window.slipsmd.moveFolder(source, '归档/Final'),
    targetDir,
  )
  void secondMove.catch((error) => console.error('Direct folder move failed:', error))
  await waitForGate('moveEntered')
  await typeLate(third, '\nKeep this text when the new draft cannot be written.\n')
  await waitForGate('oldStageEntered')
  await application.evaluate(() => globalThis.__folderRace.releaseMove())
  await waitForGate('stageEntered')
  await expectMovedBeforeHandoff()
  await application.evaluate(() => globalThis.__folderRace.releaseOldStage())
  await waitForGate('oldStageRejected')
  assert.match(
    await application.evaluate(() => globalThis.__folderRace.oldStageError),
    /ENOENT/,
    'The old request must fail at the retired path',
  )
  await application.evaluate(() => globalThis.__folderRace.releaseStage())
  await secondMove
  await third.locator('.primary-document .error-banner').waitFor({ state: 'visible' })
  assert.ok(
    (await third.locator('.primary-document .cm-content').textContent()).includes(
      'Keep this text when the new draft cannot be written.',
    ),
  )
  const finalSubNote = path.join(finalDir, 'Sub', 'SubNote.md')
  assert.ok(!(await fs.readFile(finalSubNote, 'utf8')).includes('Keep this text'))
  await application.evaluate(() => globalThis.__folderRace.restore())
  await third.getByRole('button', { name: '保存', exact: true }).click()
  await expectDiskText(finalSubNote, 'Keep this text when the new draft cannot be written.')

  await application.close()
  application = undefined

  // Restart and verify persisted pin resolves to the moved folder
  application = await launchApp(home)
  const relaunched = await application.firstWindow()
  relaunched.on('pageerror', (error) => errors.push(error.message))
  await relaunched.waitForSelector('.pin-list .pin-open')
  const persistedPin = await relaunched.locator('.pin-list .pin-open').first().textContent()
  assert.ok(persistedPin?.includes('Final'), `Expected persisted pin label, got: ${persistedPin}`)
  await relaunched.locator('.pin-list .pin-open').first().click()
  await relaunched.waitForFunction(
    (name) => document.querySelector('.sidebar > .workspace-heading > span')?.textContent === name,
    'Final',
  )

  assert.deepEqual(errors, [], `Uncaught renderer errors: ${errors.join('; ')}`)
  console.log(
    'PASS: folder move preserves late edits, gated saves, failed drafts, closed history, nested workspaces, watchers, indexes, and pins',
  )
} catch (error) {
  // Preserve the original assertion if teardown also fails.
  console.error('Desktop assertion failed:', error)
  throw error
} finally {
  await restoreDesktopFixture(application, () => globalThis.__folderRace?.restore())
  await closeDesktopFixture(application, allocatedTemp)
}

async function expectPathMissing(p) {
  await assert.rejects(fs.stat(p), { code: 'ENOENT' })
}
