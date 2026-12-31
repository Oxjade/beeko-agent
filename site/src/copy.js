// The button beside the lines of a terminal copies them. Without the right to copy, it selects them.
import { after } from '../../look/motion.js';

export function mountCopy() {
  for (const box of document.querySelectorAll('.code')) {
    const code = box.querySelector('code'), button = box.querySelector('button');
    let back = null;
    button.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(code.textContent); button.textContent = 'Copied'; }
      catch { getSelection().selectAllChildren(code); button.textContent = 'Selected'; }
      back?.();
      back = after(1800, () => { button.textContent = 'Copy'; });
    });
  }
}
