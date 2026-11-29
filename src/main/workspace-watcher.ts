import type { FSWatcher } from 'chokidar'

export async function waitForWatcherReady(
  watcher: FSWatcher,
  signal: AbortSignal,
  timeout = 10000,
) {
  try {
    await new Promise<void>((resolve, reject) => {
      const ready = () => {
        cleanup()
        resolve()
      }
      const failed = (error: unknown) => {
        cleanup()
        reject(error)
      }
      const aborted = () => failed(new Error('工作区窗口已关闭。'))
      const timer = setTimeout(
        () => failed(new Error('文件监听启动超时，请重新打开工作区。')),
        timeout,
      )
      timer.unref()
      const cleanup = () => {
        clearTimeout(timer)
        watcher.off('ready', ready)
        watcher.off('error', failed)
        signal.removeEventListener('abort', aborted)
      }
      watcher.once('ready', ready)
      watcher.once('error', failed)
      signal.addEventListener('abort', aborted, { once: true })
      if (signal.aborted) aborted()
    })
  } catch (error) {
    await watcher.close()
    throw error
  }
}
