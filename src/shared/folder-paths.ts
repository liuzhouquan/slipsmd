// Callers supply canonical absolute paths. Preserve spelling and separator boundaries.
export function replaceFolderPrefix(candidate: string, fromDir: string, toDir: string) {
  const windows = /^[a-z]:[\\/]/i.test(fromDir) || fromDir.startsWith('\\\\')
  const trailing = windows ? /[\\/]+$/ : /\/+$/
  const from = fromDir.replace(trailing, '')
  if (candidate === from) return toDir
  if (!candidate.startsWith(from + '/') && !(windows && candidate.startsWith(from + '\\')))
    return null
  return toDir.replace(trailing, '') + candidate.slice(from.length)
}
