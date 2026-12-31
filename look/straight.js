// The way from any thing straight to any other, for blocks.js. A change of mind on the way does not finish the wrong
// thing first: every block lets go into the stream, and there they all turn to the new thing.
import { clamp, Spring } from './motion.js';

const TIME = 1.35; // How long a journey takes, in seconds.
const OPEN = 0.46; // About half way most blocks are in the stream. Here they wait for each other when the wish changes.

export class Straight {
  // can(thing) says whether its blocks are ready. Until then the blocks keep what they have.
  constructor(at, can) { this.can = can; this.free = new Spring(0, { time: 0.5 }); this.stand(at); }
  stand(at) { this.from = this.to = this.wanted = this.trip = at; this.at = this.speed = this.push = this.turned = 0; this.time = TIME; this.free.jump(0); }
  // Out of the stream into the first thing.
  gather() { this.free.jump(1).tune(1.7).to = 0; }
  move(dt) {
    const { free, wanted } = this, lost = wanted !== this.to && wanted !== this.from && this.can(wanted), left = this.at >= 0.02 || free.value > 0.02;
    if (lost && !left) { this.at = 0; this.to = this.trip = wanted; }
    // Everything is in the stream: nobody sees that it now leads somewhere else.
    else if (lost && free.value > 0.95) { if (this.from === this.to) this.from = wanted; this.to = wanted; this.time = TIME * 0.72; free.tune(0.8); }
    if (lost && left && free.value < 0.95) free.tune(0.5);
    free.to = lost && left && wanted !== this.to ? 1 : 0;
    free.move(dt);
    this.turned += dt * Math.max(Math.abs(this.speed), 0.8 * free.value); // How far the stream has turned.
    if (this.from === this.to) return;
    const goal = wanted === this.to ? 1 : wanted === this.from ? 0 : OPEN;
    this.push += (60 * (goal - this.at) / this.time ** 3 - 36 * this.speed / this.time ** 2 - 9 * this.push / this.time) * dt;
    this.speed += this.push * dt; this.at += this.speed * dt;
    if (goal !== OPEN && free.value < 1e-3 && Math.abs(goal - this.at) < 0.004 && Math.abs(this.speed) < 0.05) this.stand(wanted);
  }
  get still() { return this.from === this.to && this.wanted === this.to && this.free.value < 1e-3; }
  // The rest of blocks.js knows a pair of things in the order of the list, and how far it is from the lower to the higher.
  get low() { return Math.min(this.from, this.to); }
  get high() { return Math.max(this.from, this.to); }
  get step() { return this.from <= this.to ? this.at : 1 - this.at; }
  // How completely a thing stands, 0 to 1.
  near(i) { return (this.from === this.to ? Number(i === this.to) : i === this.to ? clamp(this.at) : i === this.from ? 1 - clamp(this.at) : 0) * (1 - clamp(this.free.value)); }
}
