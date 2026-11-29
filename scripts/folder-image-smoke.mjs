import { _electron as electron } from 'playwright-core'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import assert from 'node:assert/strict'
import { closeDesktopFixture } from './desktop-fixture.mjs'

const root = path.resolve('.')
const packaged = process.argv.includes('--packaged')
const allocatedTemp = await fs.mkdtemp(path.join(os.tmpdir(), 'slipsmd-folder-image-'))
let application
let server
let response
try {
  const temp = await fs.realpath(allocatedTemp)
  const work = path.join(temp, 'Workspace')
  const source = path.join(work, 'Source')
  const note = path.join(source, 'Note.md')
  const profile = path.join(temp, 'profile')
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII='
  let requestArrived
  let uploadFile
  const request = new Promise((resolve) => (requestArrived = resolve))

  async function diskContains(file, text) {
    const deadline = Date.now() + 10000
    while (!(await fs.readFile(file, 'utf8')).includes(text)) {
      if (Date.now() > deadline) assert.fail('Missing disk text: ' + text)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  }
  async function paste(page) {
    await page.locator('.primary-document .cm-content').click()
    await page.keyboard.press('Control+End')
    await page.evaluate((data) => {
      const transfer = new DataTransfer()
      transfer.items.add(
        new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'image.png', {
          type: 'image/png',
        }),
      )
      document
        .querySelector('.primary-document .cm-content')
        .dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
        )
    }, png)
  }
  await fs.mkdir(source, { recursive: true })
  await fs.writeFile(note, '# Note\n\nImages keep their operation alive.\n')
  server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    uploadFile = JSON.parse(Buffer.concat(chunks).toString()).list[0]
    response = res
    requestArrived()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const env = {
    ...process.env,
    SLIPSMD_USER_DATA: profile,
    SLIPSMD_WORKSPACE: work,
    SLIPSMD_OPEN_FILE: note,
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

  // Acquire before FileReader: no placeholder or upload call has to exist yet.
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL
    window.__resumeImageReader = undefined
    FileReader.prototype.readAsDataURL = function (file) {
      window.__resumeImageReader = () => read.call(this, file)
      FileReader.prototype.readAsDataURL = read
    }
  })
  await page.bringToFront()
  await paste(page)
  await page.waitForFunction(() => typeof window.__resumeImageReader === 'function')
  await diskContains(note, 'slipsmd-pending:')
  await assert.rejects(
    second.evaluate((source) => window.slipsmd.moveFolder(source, 'ReaderTarget'), source),
    /处理图片/,
  )
  await page.evaluate(() => window.__resumeImageReader())
  await page.waitForFunction(() =>
    document.querySelector('.primary-document .cm-content')?.textContent?.includes('assets/'),
  )
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await diskContains(note, 'assets/')
  console.log('PASS: FileReader lease blocks another window from moving a clean placeholder')

  await page.evaluate(
    (port) =>
      window.slipsmd.updateSettings({
        imageMode: 'picgo',
        picgoUrl: `http://127.0.0.1:${port}/upload`,
      }),
    server.address().port,
  )
  await paste(page)
  await Promise.race([
    request,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('PicGo request missing')), 10000).unref(),
    ),
  ])
  await diskContains(note, 'slipsmd-pending:')
  await assert.rejects(
    second.evaluate((source) => window.slipsmd.moveFolder(source, 'PicGoTarget'), source),
    /处理图片/,
  )
  assert.ok((await fs.stat(uploadFile)).isFile())

  // Keep the main-process URL stage pending after HTTP completes; its original
  // image remains until the renderer has staged the actual Markdown replacement.
  await application.evaluate(
    (_, drafts) => {
      const fs = process.getBuiltinModule('node:fs/promises')
      const mkdir = fs.mkdir
      let release
      const gate = new Promise((resolve) => (release = resolve))
      globalThis.__imageStage = {
        entered: false,
        release,
        restore: () => {
          release()
          fs.mkdir = mkdir
        },
      }
      fs.mkdir = async (candidate, ...args) => {
        if (candidate === drafts) {
          globalThis.__imageStage.entered = true
          await gate
        }
        return mkdir(candidate, ...args)
      }
    },
    path.join(profile, 'drafts'),
  )
  response.setHeader('content-type', 'application/json')
  response.end(JSON.stringify({ success: true, result: ['https://images.example/leased.png'] }))
  await application.evaluate(async () => {
    const deadline = Date.now() + 10000
    while (!globalThis.__imageStage.entered) {
      if (Date.now() > deadline) throw new Error('Image URL stage missing')
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  })
  assert.ok((await fs.stat(uploadFile)).isFile(), 'PicGo original must survive until URL stage ACK')
  const blocked = second.evaluate(
    (source) => window.slipsmd.moveFolder(source, 'StageTarget'),
    source,
  )
  const observed = blocked.then(
    () => 'moved',
    (error) => error.message,
  )
  await application.evaluate(() => globalThis.__imageStage.restore())
  assert.match(await observed, /处理图片|未保存的笔记/)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await diskContains(note, 'https://images.example/leased.png')
  const deadline = Date.now() + 10000
  while (
    await fs.stat(uploadFile).then(
      () => true,
      () => false,
    )
  ) {
    if (Date.now() > deadline) assert.fail('ACK did not clean the pending image')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  const result = await second.evaluate(
    (source) => window.slipsmd.moveFolder(source, 'Finished'),
    source,
  )
  assert.equal(result.path, path.join(work, 'Finished'))
  await diskContains(path.join(result.path, 'Note.md'), 'https://images.example/leased.png')
  assert.ok(
    !(await fs.readFile(path.join(result.path, 'Note.md'), 'utf8')).includes('slipsmd-pending:'),
  )
  console.log(
    'PASS: slow PicGo and URL stage protect source and original image; completed content moves normally',
  )
} catch (error) {
  // Preserve the original assertion if teardown also fails.
  console.error('Desktop assertion failed:', error)
  throw error
} finally {
  if (application)
    await application.evaluate(() => globalThis.__imageStage?.restore()).catch(() => {})
  response?.destroy()
  if (server) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  await closeDesktopFixture(application, allocatedTemp)
}
