export default defineNuxtPlugin(() => {
  const liveSync = useLiveSync()
  liveSync.start()
  import.meta.hot?.dispose(liveSync.stop)
})
