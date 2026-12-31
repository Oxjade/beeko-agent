// el('button.round', { type: 'button', onclick }, 'Text', child) makes an element. Text is always set as text.
export function el(kind, props = {}, ...children) {
  const [tag, ...classes] = kind.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}
/** As many whole words as fit on the one line of this element. When there is not even room for the fewest, it stays empty. */
export function fitWords(line, text, fewest = 1) {
  const words = text.split(' ');
  line.textContent = text;
  while (line.textContent && line.scrollWidth > line.clientWidth) { words.pop(); line.textContent = words.length < fewest ? '' : `${words.join(' ').replace(/[.,:;!?]+$/, '')}…`; }
}
