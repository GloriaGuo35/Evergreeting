// Turns hand and face landmarks into gesture events.
//
// Hands arrive as 21 points in display pixels (already mirrored like a selfie):
// 0 wrist, 1-4 thumb (4 = tip), 5-8 index, 9-12 middle, 13-16 ring, 17-20 pinky.
// Distances are measured in "hand units" (wrist to middle knuckle) so the
// thresholds work whether you stand close to the camera or far away.
//
// Several people can be in frame at once. Each hand is given to the nearest
// face, poses are looked for per person, and each person has their own hold
// timers and cooldowns, so everyone's gestures and expressions are recognized.

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// `steady`: the most a hand may move (hand lengths per second) while holding the pose.
export const HOLDS = {
  heart: { ms: 550, cooldown: 2200, steady: 2.2 },
  tree: { ms: 700, cooldown: 6000, steady: 2.2 },
  palms: { ms: 650, cooldown: 2200, steady: 2.2 },
  frame: { ms: 1000, cooldown: 2500, steady: 4, ring: 'hold for the photo booth' },
  thumbs: { ms: 400, cooldown: 1800 },
  peace: { ms: 1000, cooldown: 2500, ring: 'hold to take a photo' },
};

// Hand tracking blinks out now and then; a pose survives a gap this long.
const GRACE_MS = 350;

// These take a photo or fill the whole screen, so they share one cooldown: two
// people doing one together trigger it once.
const SHARED = new Set(['peace', 'frame', 'palms', 'tree']);

// A hand belongs to the nearest face within this many face widths.
const OWNER_REACH = 3.2;

// An "L": index finger out, thumb sticking out to the side, other fingers folded.
// Measured loosely, so it works with relaxed fingers and at any angle.
export function isL(p, h) {
  const reach = i => gap(p[0], p[i]);
  const index = reach(8);
  const short = i => reach(i) < index * 0.8;
  const folded = short(12) && (short(16) || short(20));
  const indexStraight = gap(p[5], p[8]) / h.unit > 0.5;
  const thumb = { x: p[4].x - p[2].x, y: p[4].y - p[2].y };
  const finger = { x: p[8].x - p[5].x, y: p[8].y - p[5].y };
  const cos = (thumb.x * finger.x + thumb.y * finger.y) / ((Math.hypot(thumb.x, thumb.y) * Math.hypot(finger.x, finger.y)) || 1);
  const thumbOut = cos < 0.6 && gap(p[4], p[5]) / h.unit > 0.35;
  return index > gap(p[0], p[6]) * 1.1 && indexStraight && folded && thumbOut;
}

export function describeHand(p) {
  const unit = gap(p[0], p[9]) || 1;
  const wrist = p[0];
  const extended = (tip, joint) => gap(wrist, p[tip]) > gap(wrist, p[joint]) * 1.2;
  const curled = (tip, joint) => gap(wrist, p[tip]) < gap(wrist, p[joint]) * 1.02;
  const h = {
    unit,
    up: { index: extended(8, 6), middle: extended(12, 10), ring: extended(16, 14), pinky: extended(20, 18) },
    down: { index: curled(8, 6), middle: curled(12, 10), ring: curled(16, 14), pinky: curled(20, 18) },
  };
  h.open = h.up.index && h.up.middle && h.up.ring && h.up.pinky;
  h.fist = Object.values(h.down).filter(Boolean).length >= 3;
  h.fingersUp = p[12].y < p[0].y - 0.8 * unit;
  return h;
}

/**
 * Which poses are visible in this frame.
 * @param {{id: string, person: any, owner: string, p: {x,y}[], h: object}[]} hands
 * @returns {{type: string, key: string, hands: object[], x: number, y: number}[]}
 *   `key` says who made the pose (one person, or two friends together).
 */
export function findPoses(hands) {
  const found = [];
  for (const hand of hands) {
    const { p, h } = hand;
    const pose = (type, x, y) => found.push({ type, key: hand.owner, hands: [hand], x, y });
    if (h.up.index && h.up.middle && h.down.ring && h.down.pinky && gap(p[8], p[12]) / h.unit > 0.3 && p[8].y < p[0].y) {
      pose('peace', (p[8].x + p[12].x) / 2, (p[8].y + p[12].y) / 2);
    }
    const allCurled = h.down.index && h.down.middle && h.down.ring && h.down.pinky;
    if (allCurled && gap(p[4], p[5]) / h.unit > 0.4 && p[4].y < p[3].y && p[3].y < p[2].y && p[4].y < p[5].y - 0.3 * h.unit) {
      pose('thumbs', p[4].x, p[4].y);
    }
  }

  // Two-hand poses: try each pair, one person's own two hands first, then the closest.
  const pairs = [];
  for (let i = 0; i < hands.length; i++) {
    for (let j = i + 1; j < hands.length; j++) pairs.push([hands[i], hands[j]]);
  }
  const samePerson = ([a, b]) => a.person === b.person;
  pairs.sort((x, y) => samePerson(y) - samePerson(x) || gap(x[0].p[0], x[1].p[0]) - gap(y[0].p[0], y[1].p[0]));
  const used = {}; // pose type -> ids of hands already in one
  for (const pair of pairs) {
    const [a, b] = pair;
    const same = samePerson(pair);
    const take = (type, x, y) => {
      const taken = (used[type] ??= new Set());
      if (taken.has(a.id) || taken.has(b.id)) return false;
      taken.add(a.id);
      taken.add(b.id);
      found.push({ type, key: same ? a.owner : [a.owner, b.owner].sort().join('+'), hands: pair, x, y });
      return true;
    };
    const unit = (a.h.unit + b.h.unit) / 2;
    const indexGap = gap(a.p[8], b.p[8]) / unit;
    const thumbGap = gap(a.p[4], b.p[4]) / unit;
    const indexY = (a.p[8].y + b.p[8].y) / 2;
    const thumbY = (a.p[4].y + b.p[4].y) / 2;
    // Heart: index tips meet on top, thumb tips meet below. Two friends can make one together.
    const heart = indexGap < 0.38 && thumbGap < 0.38 && indexY < thumbY - 0.4 * unit
      && take('heart', (a.p[8].x + b.p[8].x + a.p[4].x + b.p[4].x) / 4, (indexY + thumbY) / 2);
    // Roof: index tips meet on top, thumbs spread wide.
    const roof = indexGap < 0.38 && thumbGap > 1.5 && indexY < thumbY - 0.6 * unit
      && take('tree', (a.p[8].x + b.p[8].x) / 2, indexY);
    // The rest need one person's own two hands, so two people each raising a hand don't count.
    if (!same) continue;
    // Palms out: two open hands, fingers up, side by side and apart.
    if (!heart && !roof && a.h.open && b.h.open && a.h.fingersUp && b.h.fingersUp
      && gap(a.p[0], b.p[0]) / unit > 2.3 && Math.abs(a.p[0].y - b.p[0].y) / unit < 1.2) {
      take('palms', (a.p[9].x + b.p[9].x) / 2, (a.p[9].y + b.p[9].y) / 2);
    }
    // Frame: both hands make an L.
    if (isL(a.p, a.h) && isL(b.p, b.h)) take('frame', (a.p[5].x + b.p[5].x) / 2, (a.p[5].y + b.p[5].y) / 2);
  }
  return found;
}

/** Give each hand to the nearest face, if one is close enough. */
export function assignOwners(hands, faces) {
  for (const hand of hands) {
    let best = null;
    let bestDistance = Infinity;
    faces.forEach((face, i) => {
      const center = { x: face.box.x + face.box.w / 2, y: face.box.y + face.box.h / 2 };
      const distance = gap(hand.p[0], center) / (face.box.w || 1);
      if (distance < bestDistance) { bestDistance = distance; best = face.id ?? `#${i}`; }
    });
    hand.person = bestDistance < OWNER_REACH ? best : null;
    hand.owner = hand.person != null ? `face:${hand.person}` : `hand:${hand.id}`;
  }
  return hands;
}

export class GestureEngine {
  constructor() {
    this.holds = {}; // "type@who" -> { type, since, seen, fired }
    this.cooling = {}; // "type@who" (or just "type" for SHARED) -> time it can fire again
    this.wrists = {}; // hand id -> { x, y, t, speed, seen }
    this.shakes = {}; // hand id -> { xs, until, seen }
    this.kisses = {}; // face id -> { since, until, seen }
    this.raises = {}; // face id -> { since, until, seen }
    this.speed = 0;
    this.suppressed = new Set();
  }

  suppress(types = []) {
    this.suppressed = new Set(types);
    for (const [id, hold] of Object.entries(this.holds)) if (this.suppressed.has(hold.type)) delete this.holds[id];
  }

  /**
   * @param {{key: string, p: {x:number,y:number}[]}[]} rawHands display-pixel landmarks; `key` stays the same for one hand between frames
   * @param {{id?: any, box: {x,y,w,h}, mouth: {x,y}, pucker: number, funnel: number}[]} faces largest first
   */
  update(rawHands, faces, now) {
    const hands = assignOwners(rawHands.map(hand => ({ ...hand, id: hand.key, h: describeHand(hand.p) })), faces);
    const events = [];
    const holding = [];

    // How fast each hand is moving (only counted when the tracker has new positions).
    for (const hand of hands) {
      const { id, p, h } = hand;
      const before = this.wrists[id];
      const moved = !before || before.x !== p[0].x || before.y !== p[0].y;
      let speed = before?.speed ?? 0;
      if (before && moved && now > before.t) speed = speed * 0.6 + 0.4 * (gap(p[0], before) / h.unit / ((now - before.t) / 1000));
      this.wrists[id] = moved ? { x: p[0].x, y: p[0].y, t: now, speed, seen: now } : { ...before, speed, seen: now };
      hand.speed = speed;
    }
    this.speed = Math.max(0, ...hands.map(hand => hand.speed));

    const poses = findPoses(hands);
    const handled = new Set();
    for (const pose of poses) {
      const spec = HOLDS[pose.type];
      const id = `${pose.type}@${pose.key}`;
      if (handled.has(id) || this.suppressed.has(pose.type)) continue;
      // Only the hands making this pose need to hold still.
      if (spec.steady && Math.max(...pose.hands.map(hand => hand.speed)) > spec.steady) continue;
      handled.add(id);
      const hold = (this.holds[id] ??= { type: pose.type, since: now, fired: false });
      hold.seen = now;
      const coolKey = SHARED.has(pose.type) ? pose.type : id;
      if (hold.fired || now < (this.cooling[coolKey] ?? 0)) continue;
      const progress = Math.min(1, (now - hold.since) / spec.ms);
      if (progress >= 1) {
        hold.fired = true;
        this.cooling[coolKey] = now + spec.cooldown;
        // Someone else holding the same shared pose shouldn't set it off again right after.
        if (SHARED.has(pose.type)) for (const other of Object.values(this.holds)) if (other.type === pose.type) other.fired = true;
        events.push({ type: pose.type, x: pose.x, y: pose.y, who: pose.key });
      } else if (spec.ring) {
        holding.push({ type: pose.type, progress, x: pose.x, y: pose.y, label: spec.ring });
      }
    }
    for (const [id, hold] of Object.entries(this.holds)) if (now - hold.seen > GRACE_MS) delete this.holds[id];

    faces.forEach((face, i) => {
      const who = face.id ?? `#${i}`;
      const owner = `face:${who}`;

      // Puckered lips, held briefly: blow a kiss.
      const kiss = (this.kisses[who] ??= { since: 0, until: 0 });
      kiss.seen = now;
      if (face.pucker > 0.55 && face.funnel < 0.6 && !this.suppressed.has('kiss')) {
        kiss.since ||= now;
        if (now - kiss.since > 260 && now > kiss.until) {
          kiss.until = now + 2400;
          kiss.since = 0;
          // Fly toward a hand near the mouth, if there is one.
          let dir = { x: 0, y: 0 };
          const near = hands.map(hand => hand.p[9]).filter(q => gap(q, face.mouth) < face.box.w * 1.2)
            .sort((a, b) => gap(a, face.mouth) - gap(b, face.mouth))[0];
          if (near) {
            const d = gap(near, face.mouth) || 1;
            dir = { x: (near.x - face.mouth.x) / d, y: (near.y - face.mouth.y) / d };
          }
          events.push({ type: 'kiss', x: face.mouth.x, y: face.mouth.y, dir, who: owner });
        }
      } else {
        kiss.since = 0;
      }

      // An open hand raised above your own head: hang the mistletoe over you.
      const raise = (this.raises[who] ??= { since: 0, until: 0 });
      raise.seen = now;
      const raised = !this.suppressed.has('mistletoe') && hands.some(({ person, p, h }) => person === who
        && h.open && p[0].y < face.box.y - face.box.h * 0.05 && p[12].y < face.box.y);
      if (raised) {
        raise.since ||= now;
        if (now - raise.since > 450 && now > raise.until) {
          raise.until = now + 4000;
          events.push({ type: 'mistletoe', x: face.box.x + face.box.w / 2, y: face.box.y, who: owner });
        }
      } else {
        raise.since = 0;
      }
    });

    // A fist shaken side to side: snow globe. It fills the screen, so it has one shared cooldown.
    for (const { id, owner, p, h } of hands) {
      const track = (this.shakes[id] ??= { xs: [], until: 0 });
      track.seen = now;
      if (!h.fist) { track.xs = []; continue; }
      track.xs.push({ x: p[0].x, t: now });
      track.xs = track.xs.filter(s => now - s.t < 900);
      const swing = h.unit * 0.35;
      let flips = 0, direction = 0, anchor = track.xs[0].x;
      for (const s of track.xs) {
        const moved = s.x - anchor;
        if (Math.abs(moved) > swing) {
          if (direction && Math.sign(moved) !== direction) flips++;
          direction = Math.sign(moved);
          anchor = s.x;
        }
      }
      if (flips >= 3 && now > track.until && now > (this.cooling.shake ?? 0)) {
        track.until = now + 3200;
        this.cooling.shake = track.until;
        track.xs = [];
        events.push({ type: 'shake', x: p[0].x, y: p[0].y, who: owner });
      }
    }

    // Forget hands and faces that left a while ago (their cooldowns have long passed).
    for (const table of [this.wrists, this.shakes, this.kisses, this.raises]) {
      for (const [id, entry] of Object.entries(table)) if (now - entry.seen > 5000) delete table[id];
    }

    return { events, holding, hands, poses: [...new Set(poses.map(pose => pose.type))] };
  }
}
