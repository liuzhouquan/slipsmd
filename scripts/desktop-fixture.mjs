import fs from 'node:fs/promises'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import path from 'node:path'

// Debugger restoration is best effort; it must not prevent process shutdown.
export async function restoreDesktopFixture(application, restore, timeout = 1000) {
  if (!application) return
  let timer
  try {
    await Promise.race([
      application.evaluate(restore),
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeout)
      }),
    ])
  } catch {
    // A failed/disconnected debugger still proceeds to the bounded shutdown below.
  } finally {
    clearTimeout(timer)
  }
}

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
        if (process.platform === 'win32') {
          // A parent-only kill leaves Chromium children holding the fixture profile.
          await new Promise((resolve, reject) => {
            execFile(
              path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/taskkill.exe'),
              ['/PID', String(child.pid), '/T', '/F'],
              { timeout: 5000, windowsHide: true },
              (error) => {
                if (error && child.exitCode === null && child.signalCode === null) reject(error)
                else resolve()
              },
            )
          })
        } else child.kill('SIGKILL')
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
  // Windows may briefly retain a Chromium database lock after the process exits.
  // Bound retries to filesystem cleanup; never rerun a product assertion.
  await fs.rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}
