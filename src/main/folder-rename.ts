import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { getSystemErrorName } from 'node:util'
import path from 'node:path'

export const folderRenameHelperName =
  process.platform === 'win32' ? 'move-folder.ps1' : 'rename-folder'

async function renameWindowsFolder(source: string, target: string, helper: string) {
  let program: string
  try {
    program = await fs.readFile(helper, 'utf8')
  } catch {
    throw Object.assign(new Error('安全移动组件不可用，请重新构建或安装应用。'), {
      code: 'ENOTSUP',
    })
  }
  const before = await fs.lstat(source, { bigint: true })
  if (!before.isDirectory())
    throw Object.assign(new Error('源路径不是普通文件夹。'), { code: 'ENOTDIR' })
  const executable = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32/WindowsPowerShell/v1.0/powershell.exe',
  )
  try {
    await new Promise<void>((resolve, reject) => {
      const child = execFile(
        executable,
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          Buffer.from(program, 'utf16le').toString('base64'),
        ],
        { maxBuffer: 2048, timeout: 30000, windowsHide: true },
        (error, _stdout, stderr) => {
          if (!error) return resolve()
          let number: number | undefined
          try {
            number = JSON.parse(stderr).win32
          } catch {
            /* Policy/startup failures have no protocol reply. */
          }
          const codes: Record<number, string> = {
            2: 'ENOENT',
            3: 'ENOENT',
            5: 'EACCES',
            17: 'EXDEV',
            32: 'EBUSY',
            80: 'EEXIST',
            145: 'ENOTEMPTY',
            183: 'EEXIST',
            206: 'ENAMETOOLONG',
          }
          const code = typeof number === 'number' ? (codes[number] ?? 'EIO') : 'ENOTSUP'
          reject(
            Object.assign(
              new Error(
                typeof number === 'number'
                  ? `文件夹安全移动失败（Windows ${number}）。`
                  : '安全移动组件未能完成，请检查系统 PowerShell 或重新安装应用。',
              ),
              { code },
            ),
          )
        },
      )
      child.stdin?.on('error', () => {})
      child.stdin?.end(JSON.stringify({ source, target }), 'utf8')
    })
  } catch (error) {
    // A killed bridge could have completed the syscall before replying. Reconcile
    // its observed identity; this never performs another move or replaces a target.
    const old = await fs.lstat(source, { bigint: true }).catch(() => undefined)
    const moved = await fs.lstat(target, { bigint: true }).catch(() => undefined)
    if (!old && moved?.isDirectory() && moved.dev === before.dev && moved.ino === before.ino) return
    throw error
  }
}

export async function renameFolderNoReplace(source: string, target: string, helper: string) {
  if (process.platform === 'win32') {
    await renameWindowsFolder(source, target, helper)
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
