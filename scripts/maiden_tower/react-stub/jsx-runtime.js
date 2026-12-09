export const Fragment = Symbol.for('fragment')
export const jsx = (type, props, key) => ({ type, props: props || {}, key })
export const jsxs = jsx
export const jsxDEV = jsx
