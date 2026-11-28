import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { DocumentStore } from '../src/main/documents'

let root: string, source: string, note: string, store: DocumentStore
beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'slipsmd-image-lease-')))
  source = path.join(root, 'Source')
  note = path.join(source, 'Note.md')
  await fs.mkdir(source)
  await fs.writeFile(note, '# Note\n')
  store = new DocumentStore(path.join(root, 'drafts'))
  await store.open(note, 1)
})
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('document image operation leases', { timeout: 45000 }, () => {
  it('protects a clean saved placeholder from both file and folder relocation', async () => {
    const token = await store.beginImage(note, 1)
    await expect(store.release(note, 1)).rejects.toThrow('仍在处理')
    const doc = await store.open(note, 1)
    await store.stage(note, '# Note\n![pending](slipsmd-pending:test)', 1, doc.revision)
    await store.save(note, 1)
    expect(store.dirty(1)).toBe(false)
    await expect(store.relocateFolder(source, path.join(root, 'Target'))).rejects.toThrow(
      '处理图片',
    )
    await expect(store.relocate(note, path.join(source, 'Other.md'), 1)).rejects.toThrow('处理图片')
    expect(store.startImageUpload(token, 1)).toBe(note)
    store.finishImageUpload(token, 1)
    store.endImage(token, 1)
    await store.relocateFolder(source, path.join(root, 'Target'))
  })
  it('requires the document owner and does not allow another window or early release', async () => {
    await expect(store.beginImage(note, 2)).rejects.toThrow('另一个窗口')
    const token = await store.beginImage(note, 1)
    expect(() => store.startImageUpload(token, 2)).toThrow('已失效')
    store.startImageUpload(token, 1)
    expect(() => store.endImage(token, 1)).toThrow('仍在处理')
    expect(() => store.startImageUpload(token, 1)).toThrow('已提交')
    store.finishImageUpload(token, 1)
    store.endImage(token, 1)
  })
  it('releases an abandoned FileReader lease but retains in-flight IO until it finishes', async () => {
    const idle = await store.beginImage(note, 1)
    store.abandon(1)
    expect(() => store.startImageUpload(idle, 1)).toThrow('已失效')
    await store.open(note, 2)
    const uploading = await store.beginImage(note, 2)
    store.startImageUpload(uploading, 2)
    store.abandon(2)
    await expect(store.relocateFolder(source, path.join(root, 'Target'))).rejects.toThrow(
      '处理图片',
    )
    store.finishImageUpload(uploading, 2)
    await store.relocateFolder(source, path.join(root, 'Target'))
  })
})
