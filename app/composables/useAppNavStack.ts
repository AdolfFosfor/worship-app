import { isAppNavRootPath, pathOnly } from '~/utils/appNavRoots'
import { sessionStore } from '~/utils/storage'

/**
 * Логический стек навигации в sessionStorage — переживает reloadNuxtApp / PTR.
 * Нужен, потому что в TMA после обновления history часто «пустой» и Back закрывает Mini App.
 */

const STORAGE_KEY = 'worship-nav-stack'
const MAX_DEPTH = 40

function readStack(): string[] {
  const parsed = sessionStore.getJson(STORAGE_KEY)
  if (!Array.isArray(parsed)) return []
  return parsed.filter(
    (item): item is string => typeof item === 'string' && item.startsWith('/') && !item.startsWith('//'),
  )
}

function writeStack(stack: string[]) {
  // Убираем подряд идущие дубликаты (частый источник A↔B лупов)
  const deduped = stack.filter((item, i) => item !== stack[i - 1])
  sessionStore.setJson(STORAGE_KEY, deduped.slice(-MAX_DEPTH))
}

/** Жёстко задать стек (fallback / корень / анти-луп). */
export function resetAppNavStack(fullPath: string) {
  writeStack([fullPath])
}

/** После cold start / PTR: текущий URL должен быть вершиной, история до него сохраняется. */
export function ensureAppNavStack(fullPath: string) {
  const stack = readStack()
  const top = stack.at(-1)
  if (top === fullPath) return
  if (top && pathOnly(top) === pathOnly(fullPath)) {
    writeStack([...stack.slice(0, -1), fullPath])
    return
  }

  let idx = stack.lastIndexOf(fullPath)
  if (idx < 0) idx = stack.map(pathOnly).lastIndexOf(pathOnly(fullPath))
  writeStack([...(idx >= 0 ? stack.slice(0, idx) : stack), fullPath])
}

/** Обычный переход вперёд (не pop). Корневые вкладки сбрасывают стек. */
export function trackAppNavForward(toFullPath: string, fromFullPath: string) {
  const toPath = pathOnly(toFullPath)
  if (isAppNavRootPath(toPath)) {
    writeStack([toFullPath])
    return
  }

  const stack = readStack()
  const top = stack.at(-1)
  if (!top) {
    writeStack(isAppNavRootPath(pathOnly(fromFullPath)) ? [fromFullPath, toFullPath] : [toFullPath])
    return
  }
  if (top === toFullPath) return

  const fromPath = pathOnly(fromFullPath)
  const existingIdx = stack.map(pathOnly).lastIndexOf(toPath)
  // Не пушим A→B→A: если цель уже ниже вершины — обрезаем до неё
  if (existingIdx >= 0 && existingIdx < stack.length - 1) {
    writeStack([...stack.slice(0, existingIdx), toFullPath])
  } else if (pathOnly(top) === toPath && pathOnly(top) !== fromPath) {
    writeStack([...stack.slice(0, -1), toFullPath])
  } else {
    writeStack([...stack, toFullPath])
  }
}

/** Pop текущей вершины; возвращает новый top или null. */
export function popAppNavStack(): string | null {
  const stack = readStack()
  if (stack.length <= 1) return null
  stack.pop()
  writeStack(stack)
  return stack.at(-1) ?? null
}
