export default defineNuxtPlugin({
  name: 'live-sync',
  setup() {
    const liveSync = useLiveSync()
    liveSync.start()

    if (import.meta.hot) {
      import.meta.hot.dispose(() => {
        liveSync.stop()
      })
    }
  },
})
