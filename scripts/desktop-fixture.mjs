import fs from 'node:fs/promises'
import { once } from 'node:events'

export async function closeDesktopFixture(application, temp) {
  if (application) {
    const child = application.process()
    let timer
    try {
      await Promise.race([
        application.close(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Electron close timed out')), 5000)
        }),
      ])
    } catch {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit')
        child.kill('SIGKILL')
        let exitTimer
        try {
          await Promise.race([
            exited,
            new Promise((_, reject) => {
              exitTimer = setTimeout(
                () =>
                  reject(new Error('Electron did not exit; retained temporary workspace: ' + temp)),
                5000,
              )
            }),
          ])
        } finally {
          clearTimeout(exitTimer)
        }
      }
    } finally {
      clearTimeout(timer)
    }
    if (child.exitCode === null && child.signalCode === null)
      throw new Error('Electron is still running; retained temporary workspace: ' + temp)
  }
  await fs.rm(temp, { recursive: true, force: true })
}
