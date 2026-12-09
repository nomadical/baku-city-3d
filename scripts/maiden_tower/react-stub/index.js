// Minimal React stand-in: run hooks once, keep JSX as plain data, so a component's geometry can be built in Node.
export const useMemo = f => f()
export const useCallback = f => f
export const useEffect = () => {}
export const useLayoutEffect = () => {}
export const useRef = v => ({ current: v })
export const useState = v => [typeof v === 'function' ? v() : v, () => {}]
export const Fragment = Symbol.for('fragment')
export default { useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState, Fragment }
