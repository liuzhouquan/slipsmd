import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
// Windows uses a fixed .NET API bridge; Linux needs RENAME_NOREPLACE.
if (process.platform === 'win32') {
  await fs.mkdir(path.join(root, 'out/native'), { recursive: true })
  await fs.copyFile(
    path.join(root, 'native/move-folder.ps1'),
    path.join(root, 'out/native/move-folder.ps1'),
  )
}
if (process.platform === 'linux') {
  const output = path.join(root, 'out/native')
  await fs.mkdir(output, { recursive: true })
  const result = spawnSync(
    'cc',
    [
      '-std=c11',
      '-O2',
      '-Wall',
      '-Wextra',
      '-Werror',
      path.join(root, 'native/rename-folder.c'),
      '-o',
      path.join(output, 'rename-folder'),
    ],
    { stdio: 'inherit' },
  )
  if (result.error)
    throw new Error('Linux builds require a C compiler (cc).', { cause: result.error })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
