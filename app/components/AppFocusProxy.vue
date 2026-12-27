<script setup lang="ts">
/** Держит soft KB в цепочке user-gesture до after-enter реального поля. */
const el = ref<HTMLInputElement | null>(null)

defineExpose({
  focus: () => el.value?.focus({ preventScroll: true }),
  blur: () => el.value?.blur(),
})
</script>

<template>
  <input
    ref="el"
    class="app-focus-proxy"
    type="text"
    tabindex="-1"
    aria-hidden="true"
    inputmode="text"
    autocomplete="off"
  >
</template>

<style scoped>
.app-focus-proxy {
  position: fixed;
  top: 0;
  left: 0;
  width: 1px;
  height: 1px;
  opacity: 0;
  border: 0;
  padding: 0;
  margin: 0;
  pointer-events: none;
}
</style>
