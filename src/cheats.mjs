// Cheat codes: a word typed anywhere on the map (not in a text field) switches something. Keys are kept while
// they spell the start of a code (from its second letter, so the first one still does what it does), so typing
// one does not also turn, tilt or reset the camera on the way. Each code's function gets called on the last
// letter and returns a short message, shown for a moment (toast).
export function cheatCodes(codes, toast = () => {}) {
	const words = Object.keys(codes) // in lower case
	let buf = ''
	// the longest end of s that starts some code
	const tail = s => { for (let i = 0; i < s.length; i++) if (words.some(w => w.startsWith(s.slice(i)))) return s.slice(i); return '' }
	addEventListener('keydown', e => {
		if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.target.closest?.('input, select, textarea')) return
		buf = tail(buf + e.key.toLowerCase())
		if (buf.length < 2) return
		e.stopImmediatePropagation(); e.preventDefault()
		if (words.includes(buf)) { const msg = codes[buf](); buf = ''; if (msg) toast(msg) }
	}, true)
}
