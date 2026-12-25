import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'

export interface Size {
  w: number
  h: number
}

/** The size of an element, in whole pixels, before first paint and after every change. */
export function useSize<T extends HTMLElement>(): [RefObject<T | null>, Size] {
  const ref = useRef<T>(null)
  const [size, set] = useState<Size>({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      const w = Math.round(el.offsetWidth)
      const h = Math.round(el.offsetHeight)
      set((s) => (s.w === w && s.h === h ? s : { w, h }))
    }
    read()
    const seen = new ResizeObserver(read)
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  return [ref, size]
}

/** Whether a media query holds, so that script and stylesheet agree on where the layout turns. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback((fn: () => void) => {
    const m = matchMedia(query)
    m.addEventListener('change', fn)
    return () => m.removeEventListener('change', fn)
  }, [query])
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches)
}

export const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

export const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
export const easeOut = (t: number): number => 1 - (1 - t) ** 3

/** Follows a list of numbers smoothly. Jumps when the list changes length, or when motion is unwelcome. */
export function useTween(target: number[], ms: number): number[] {
  const [now, set] = useState(target)
  const from = useRef(target)
  const key = target.map((x) => x.toFixed(2)).join()
  useEffect(() => {
    const start = from.current
    if (still() || start.length !== target.length) {
      from.current = target
      set(target)
      return
    }
    let frame = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms)
      const e = easeOut(p)
      const next = target.map((x, i) => start[i]! + (x - start[i]!) * e)
      from.current = next
      set(next)
      if (p < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [key, ms])
  return now.length === target.length ? now : target
}

/** Whether the element is on the screen, or near it. */
export function useSeen<T extends Element>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [seen, set] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((es) => set(es.at(-1)!.isIntersecting), { rootMargin: '160px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return [ref, seen]
}

/** Whether something has been so for longer than `ms`. */
export function useLate(on: boolean, ms: number): boolean {
  const [late, set] = useState(false)
  useEffect(() => {
    if (!on) return set(false)
    const id = setTimeout(() => set(true), ms)
    return () => clearTimeout(id)
  }, [on, ms])
  return on && late
}

/** The value, once it has stopped changing for `ms`. */
export function useSettled<T>(value: T, ms: number): T {
  const [v, set] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => set(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}
