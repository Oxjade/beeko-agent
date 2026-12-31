// A small editor as it could stand on a screen, drawn for the demo: the phone shows it while Beeko uses it there.
const WIDTH = 720, HEIGHT = 450, NOTES = ['Garden, Saturday', '', '- Tomatoes to the south wall', '- New soil for the raised bed', '- Ask Ada for the long ladder'];
const MENUS = ['File', 'Edit', 'Search', 'View', 'Document', 'Help'], VIEW = ['Line numbers', 'Menu bar', 'Color scheme', 'Font'], SCHEMES = ['Classic', 'Cobalt', 'Oblivion'];
const menu = (index) => ({ x: 12 + index * 84, y: 40, width: 80, height: 32 }), item = (index, row) => ({ x: 264 + index * 200, y: 74 + row * 36, width: 200, height: 36 });
/** What Beeko presses, one after the other, and where that is. */
const PLACES = [menu(3), item(0, 2), item(1, 2)];

/** The window after so many steps, as the server would send it. @param {number} step @returns {{ width: number, height: number, data: string }} */
export function windowAt(step) {
  const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT }), pen = canvas.getContext('2d'), isDark = step > 2;
  const box = ({ x, y, width, height }, color) => { pen.fillStyle = color; pen.fillRect(x, y, width, height); }, write = (text, x, y, color, font = '15px Geist, sans-serif') => { pen.fillStyle = color; pen.font = font; pen.fillText(text, x, y); };
  box({ x: 0, y: 0, width: WIDTH, height: HEIGHT }, isDark ? '#2e3436' : '#ffffff');
  box({ x: 0, y: 0, width: WIDTH, height: 38 }, '#dcd9d5'); write('garden.txt - Mousepad', 280, 25, '#333333');
  box({ x: 0, y: 38, width: WIDTH, height: 36 }, '#f4f3f1');
  const list = (all, index) => { box({ ...item(index, 0), height: all.length * 36 }, '#f9f8f7'); all.forEach((text, row) => write(text, item(index, row).x + 14, item(index, row).y + 24, '#222222')); };
  if (step === 1 || step === 2) box(menu(3), '#d3e0f3');
  MENUS.forEach((text, index) => write(text, menu(index).x + 12, 62, '#222222'));
  NOTES.forEach((text, row) => write(text, 22, 112 + row * 28, isDark ? '#eeeeec' : '#222222', '17px "Geist Mono", monospace'));
  if (step === 1 || step === 2) list(VIEW, 0);
  if (step === 2) list(SCHEMES, 1);
  return { width: WIDTH, height: HEIGHT, data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] };
}
/** Where a step goes, in parts of the window. */
export const placeAt = (step) => { const { x, y, width, height } = PLACES[step]; return [x / WIDTH, y / HEIGHT, width / WIDTH, height / HEIGHT]; };
