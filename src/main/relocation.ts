import fs from 'node:fs/promises'
import path from 'node:path'
import { isInside } from './links'
import { excludedDirectories, relativeParts, workspaceTarget } from './workspace-paths'
import { replaceFolderPrefix } from '../shared/folder-paths'
export { replaceFolderPrefix } from '../shared/folder-paths'

export async function moveTarget(source: string, root: string | null, destination: unknown) {
  const parts = relativeParts(destination)
  const inWorkspace = !!root && isInside(root, source)
  if (!inWorkspace && parts.length !== 1)
    throw new Error('单文件模式只支持同目录重命名；移动文件请先打开所在文件夹。')
  const scope = inWorkspace ? root! : path.dirname(source)
  const name = parts.pop()!
  parts.push(/\.(md|markdown)$/i.test(name) ? name : name + '.md')
  const target = await workspaceTarget(
    scope,
    parts,
    false,
    '目标文件夹不存在或不可访问，请先创建文件夹再移动。',
  )
  if (
    process.platform === 'win32' &&
    source !== target &&
    source.toLowerCase() === target.toLowerCase()
  )
    throw new Error('仅修改大小写时，请先改为一个临时文件名，再改为目标名称。')
  return target
}

export async function folderMoveTarget(source: string, root: string | null, destination: unknown) {
  if (!root || replaceFolderPrefix(source, root, root) === null)
    throw new Error('请先打开所在工作区文件夹，再重命名或移动文件夹。')
  if (path.relative(root, source) === '') throw new Error('不能直接重命名或移动当前工作区根目录。')
  const sourceParts = relativeParts(path.relative(root, source))
  if (sourceParts.some((part) => excludedDirectories.has(part)))
    throw new Error('该目录会被文件树忽略，不能移动。')
  try {
    const stat = await fs.lstat(source)
    if (!stat.isDirectory()) throw new Error('Not a directory')
  } catch {
    throw new Error('源路径不是可移动的普通文件夹。')
  }
  const parts = relativeParts(destination)
  if (parts.length === 1 && parts[0].toLowerCase() === 'chat.md')
    throw new Error('Chat.md 留作收集箱文件，请使用其他文件夹名称。')
  const target = await workspaceTarget(
    root,
    parts,
    true,
    '目标上级文件夹不存在或不可访问，请先创建上级文件夹。',
  )
  if (replaceFolderPrefix(target, root, root) === null)
    throw new Error('目标文件夹指向工作区外，不能操作该位置。')
  if (target !== source && replaceFolderPrefix(target, source, source) !== null)
    throw new Error('不能将文件夹移动到自身或其子文件夹内。')
  if (
    process.platform === 'win32' &&
    source !== target &&
    source.toLowerCase() === target.toLowerCase()
  )
    throw new Error('仅修改大小写时，请先改为一个临时文件夹名，再改为目标名称。')
  return target
}
