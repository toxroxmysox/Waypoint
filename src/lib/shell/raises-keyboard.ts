// #236 / #344 — does focusing this element open a soft keyboard? Fixed bottom
// chrome gets out of the way only then. A checkbox or button doesn't, and hiding
// for one moved the nav back over a Save button mid-tap.
const NO_KEYBOARD = new Set([
	'checkbox',
	'radio',
	'button',
	'submit',
	'reset',
	'file',
	'range',
	'color'
]);

export function raisesKeyboard(el: EventTarget | null): boolean {
	const node = el as HTMLInputElement | null;
	const tag = node?.tagName;
	if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
	return tag === 'INPUT' && !NO_KEYBOARD.has(node!.type);
}
