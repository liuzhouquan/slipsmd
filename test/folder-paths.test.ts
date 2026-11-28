import { describe, expect, it } from 'vitest'
import { replaceFolderPrefix } from '../src/shared/folder-paths'

describe('canonical folder path mapping', () => {
  it('treats backslashes as literal POSIX filename bytes, including a trailing backslash', () => {
    expect(replaceFolderPrefix('/notes/A\\evil/Note.md', '/notes/A', '/notes/B')).toBeNull()
    expect(replaceFolderPrefix('/notes/A\\child', '/notes/A\\', '/notes/B')).toBeNull()
    expect(replaceFolderPrefix('/notes/A\\/Note.md', '/notes/A\\', '/notes/B')).toBe(
      '/notes/B/Note.md',
    )
    expect(replaceFolderPrefix('/notes/A/child\\Note.md', '/notes/A', '/notes/B')).toBe(
      '/notes/B/child\\Note.md',
    )
    expect(replaceFolderPrefix('/notes/A-old/Note.md', '/notes/A', '/notes/B')).toBeNull()
  })
  it('recognizes drive and UNC directory boundaries while preserving exact case', () => {
    expect(replaceFolderPrefix('C:\\Notes\\A\\Note.md', 'C:\\Notes\\A', 'C:\\Notes\\B')).toBe(
      'C:\\Notes\\B\\Note.md',
    )
    expect(replaceFolderPrefix('C:\\Notes\\a\\Note.md', 'C:\\Notes\\A', 'C:\\Notes\\B')).toBeNull()
    expect(
      replaceFolderPrefix(
        '\\\\server\\share\\A\\Note.md',
        '\\\\server\\share\\A',
        '\\\\server\\share\\B',
      ),
    ).toBe('\\\\server\\share\\B\\Note.md')
  })
})
