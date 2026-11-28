import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { folderRenameHelperName, renameFolderNoReplace } from '../src/main/folder-rename'

const helper = path.resolve('out/native', folderRenameHelperName)
let root: string
beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'slipsmd-native-move-')))
})
afterEach(async () => {
  vi.restoreAllMocks()
  await fs.rm(root, { recursive: true, force: true })
})

describe('native directory no-replace operation', { timeout: 45000 }, () => {
  it('moves nested files without changing bytes or interpreting path punctuation', async () => {
    const source = path.join(root, '--原稿 ; $ draft')
    const target = path.join(root, 'new [目录]')
    await fs.mkdir(path.join(source, 'Nested'), { recursive: true })
    const bytes = Buffer.from('\uFEFF# Original\r\n')
    await fs.writeFile(path.join(source, 'Nested', 'Note.md'), bytes)
    await renameFolderNoReplace(source, target, helper)
    expect(await fs.readFile(path.join(target, 'Nested', 'Note.md'))).toEqual(bytes)
    await expect(fs.stat(source)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it.each(['empty', 'nonempty', 'file', 'alias'])(
    'refuses occupied %s without replacing its identity or source bytes',
    async (kind) => {
      const source = path.join(root, 'Source')
      await fs.mkdir(source)
      await fs.writeFile(path.join(source, 'Note.md'), 'source bytes')
      const empty = path.join(root, 'Empty')
      const nonempty = path.join(root, 'Nonempty')
      const file = path.join(root, 'File')
      const alias = path.join(root, 'Alias')
      await fs.mkdir(empty)
      await fs.mkdir(nonempty)
      await fs.writeFile(path.join(nonempty, 'Keep'), 'keep')
      await fs.writeFile(file, 'file bytes')
      await fs.symlink(empty, alias, process.platform === 'win32' ? 'junction' : 'dir')
      const target = { empty, nonempty, file, alias }[kind]!
      const before = await fs.lstat(target)
      await expect(renameFolderNoReplace(source, target, helper)).rejects.toBeDefined()
      const after = await fs.lstat(target)
      expect(after.ino).toBe(before.ino)
      expect(after.isSymbolicLink()).toBe(before.isSymbolicLink())
      expect(await fs.readFile(path.join(source, 'Note.md'), 'utf8')).toBe('source bytes')
      expect(await fs.readFile(file, 'utf8')).toBe('file bytes')
      expect(await fs.readFile(path.join(nonempty, 'Keep'), 'utf8')).toBe('keep')
    },
  )

  it('allows exactly one concurrent destination claim and retains the other source', async () => {
    const first = path.join(root, 'First')
    const second = path.join(root, 'Second')
    const target = path.join(root, 'Target')
    await fs.mkdir(first)
    await fs.mkdir(second)
    await fs.writeFile(path.join(first, 'Note.md'), 'first')
    await fs.writeFile(path.join(second, 'Note.md'), 'second')
    const results = await Promise.allSettled([
      renameFolderNoReplace(first, target, helper),
      renameFolderNoReplace(second, target, helper),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const winner = results[0].status === 'fulfilled' ? 'first' : 'second'
    const loser = winner === 'first' ? second : first
    expect(await fs.readFile(path.join(target, 'Note.md'), 'utf8')).toBe(winner)
    expect(await fs.readFile(path.join(loser, 'Note.md'), 'utf8')).not.toBe(winner)
  })

  it('fails closed if the platform move component is missing', async () => {
    const source = path.join(root, 'Source')
    const target = path.join(root, 'Target')
    await fs.mkdir(source)
    const rename = vi.spyOn(fs, 'rename')
    await expect(
      renameFolderNoReplace(source, target, path.join(root, 'missing')),
    ).rejects.toMatchObject({
      code: 'ENOTSUP',
    })
    expect(rename).not.toHaveBeenCalled()
    expect((await fs.stat(source)).isDirectory()).toBe(true)
    await expect(fs.stat(target)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
