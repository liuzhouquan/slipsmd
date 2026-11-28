import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { getSystemErrorName } from 'node:util'

export async function renameFolderNoReplace(source: string, target: string, helper: string) {
  if (process.platform === 'win32') {
    // Windows directory rename rejects an existing destination directory.
    try {
      await fs.rename(source, target)
    } catch (error) {
      // Classify an already-failed rename; this is not the no-replace mechanism.
      const occupied = await fs.lstat(target).then(
        () => true,
        () => false,
      )
      if (occupied) throw Object.assign(new Error('目标已存在。'), { code: 'EEXIST' })
      throw error
    }
    return
  }
  if (process.platform !== 'linux')
    throw Object.assign(new Error('此平台尚不支持安全文件夹移动。'), { code: 'ENOTSUP' })
  await new Promise<void>((resolve, reject) => {
    // No shell and no rename fallback. A helper failure cannot authorize replacement.
    execFile(helper, [source, target], { maxBuffer: 1024 }, (error, _stdout, stderr) => {
      if (!error) {
        resolve()
        return
      }
      const number = /^errno:(\d+)\s*$/.exec(stderr)?.[1]
      if (number) {
        let code: string
        try {
          code = getSystemErrorName(-Number(number))
        } catch {
          code = 'ENOTSUP'
        }
        reject(Object.assign(new Error('文件夹安全移动失败。'), { code }))
      } else {
        reject(
          Object.assign(new Error('安全移动组件不可用，请重新构建或安装应用。'), {
            code: 'ENOTSUP',
          }),
        )
      }
    })
  })
}
