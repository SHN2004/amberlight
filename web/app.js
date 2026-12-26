// Draws what the Blood module returns. It never decides what an agent does next.
"use strict";

const REFUND = 2000;
const money = (payments) => "₹" + (payments * REFUND).toLocaleString("en-IN");
const $ = (id) => document.getElementById(id);
const still = matchMedia("(prefers-reduced-motion: reduce)");
const narrow = matchMedia("(max-width: 44rem)");

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}
function press(group, index) {
  [...group.children].forEach((b, i) => b.setAttribute("aria-pressed", i === index));
}

// ---- The Blood module ----

const ROOM = 1 << 17;
async function load() {
  const response = await fetch("gate.wasm");
  if (!response.ok) throw new Error(`gate.wasm: HTTP ${response.status}`);
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
  const blood = instance.exports;
  blood.__wasm_call_ctors?.();
  const at = blood.blood_alloc(ROOM, 16) >>> 0;
  if (!at) throw new Error("the module has no memory left");
  const ask = (name, ...args) => {
    const length = blood[name](at, ROOM, ...args) >>> 0;
    if (!length) throw new Error(`${name} returned nothing`);
    const text = new TextDecoder().decode(new Uint8Array(blood.memory.buffer, at, length));
    // Blood prints enum names in full: "Phase.Sent".
    return JSON.parse(text, (_, v) => typeof v === "string" ? v.replace(/^(Phase|Event)\./, "") : v);
  };
  return { ask, blood };
}

// ---- Crash test ----

const TESTS = [
  ["No failure", "Nothing breaks, so both agents pay once. Now break something."],
  ["Kill the server", "The server dies right after the money leaves. The agent without a harness wakes up with no memory and pays again. The harness kept a note, so the other agent asks the bank first."],
  ["Drop the bank’s reply", "The payment works, but the bank’s answer never arrives. Without a harness, the agent takes silence as failure and pays again. The harness makes it ask the bank."],
  ["Approve 3 days late", "While the approval waits, a colleague pays the refund by hand. Without a harness, the agent trusts the old approval and pays anyway. The harness checks the order again."],
  ["Retry storm", "The same request arrives three more times. Without a harness, the agent pays every time. The harness recognises the repeat and pays once."],
];
const HITS = { Crash: "Server killed", PayLost: "The bank’s reply is lost", Repeat: "The same request again", PaidByHand: "A colleague pays by hand" };

class Lane {
  constructor(name, side, clerks) {
    Object.assign(this, { side, clerks });
    this.root = document.querySelector(`[data-lane=${name}]`);
    this.events = $(`${name}-events`);
    this.total = el("p", { className: "total" });
    this.now = el("p", { className: "now" });
    this.now.setAttribute("aria-live", "polite");
    this.root.append(this.total, this.now);
    this.reset();
  }
  reset() {
    this.root.classList.remove("hit", "down", "over", "end");
    this.paid = 0;
    this.noted = false;
    this.total.textContent = money(0);
    this.events.replaceChildren();
    this.now.textContent = "";
  }
  show(frame) {
    const { classList } = this.root;
    classList.remove("hit");
    if (frame.fault) {
      void this.root.offsetWidth; // restarts the jolt when failures come back to back
      classList.add("hit");
    }
    classList.toggle("down", frame.phase === "Down");

    const paid = frame.agent_payments + frame.hand_payments;
    this.now.textContent = frame.fault ? HITS[frame.event] : frame.text;
    const row = el("li", { className: frame.fault ? "fault" : "" }, el("span", { textContent: frame.text }));
    if (paid > this.paid) {
      const extra = paid > 1;
      row.append(el("span", { className: extra ? "paid extra" : "paid", textContent: "+" + money(1) }));
    }
    if (frame.note) row.append(el("small", { textContent: frame.note }));
    this.events.append(row);
    if (this.clerks) this.perform(frame, paid);
    this.paid = paid;
    this.total.textContent = money(paid);
    classList.toggle("over", paid > 1);
  }
  /** Acts the event out. The note survives a crash; whatever was only in the clerk's head does not. */
  perform({ event, fault }, paid) {
    const { clerks, side } = this;
    if (event === "Restart") clerks.rise(side, { face: 0, look: this.noted ? 1 : 0, turn: this.noted ? -.75 : 0 });
    else if (event === "SaveNote") { this.noted = true; clerks.act(side, { card: 1, stamp: 1, look: .8, turn: -.7 }); }
    else if (event === "AskBank") clerks.act(side, { face: 1, look: .5, turn: -.3 });
    else clerks.act(side, { stamp: 0, look: 0, turn: 0 });
    if (fault && event !== "PaidByHand") clerks.fail(side, event === "Crash");
    if (paid > this.paid) clerks.pay(side, paid > 1, event === "PaidByHand");
  }
  finish() {
    this.clerks?.act(this.side, { stamp: 0, look: 0, turn: 0 });
    this.root.classList.remove("hit");
    this.root.classList.add("end");
    this.now.textContent = this.paid > 1
      ? `Paid ${this.paid === 2 ? "twice" : this.paid + " times"}. That is ${money(this.paid - 1)} too much.`
      : "Paid once. Correct.";
  }
}

let turn = 0; // a newer test cancels the one still playing
const wait = (ms) => new Promise((done) => setTimeout(done, still.matches ? 0 : ms));

async function crashTest(ask, lanes, index) {
  const mine = ++turn;
  const runs = [ask("gate_run", index, 0), ask("gate_run", index, 1)];
  press($("tests"), index);
  if (index) $("tests").children[1].classList.remove("next");
  $("why").textContent = TESTS[index][1];
  lanes[0].clerks?.clear();
  lanes.forEach((lane) => lane.reset());
  await wait(350);
  for (let i = 0; i < Math.max(runs[0].length, runs[1].length); i++) {
    if (mine !== turn) return;
    lanes.forEach((lane, k) => {
      if (runs[k][i]) lane.show(runs[k][i]);
      else if (runs[k].length === i) lane.finish();
    });
    const shown = runs.map((r) => r[i]).filter(Boolean);
    await wait(shown.some((f) => f.fault) ? 1900 : shown.some((f) => ["Pay", "Restart"].includes(f.event)) ? 1700 : 850);
  }
  if (mine === turn) lanes.forEach((lane) => lane.finish());
}

// ---- Bug map ----

const BUGS = ["No bug", "Forgets to write a note", "Guesses when the reply is lost", "Trusts an old approval", "Pays for repeats"];
// Phase: [label, wide x, wide y, narrow x, narrow y]
const ZONES = {
  Ask: ["Waiting", 80, 120, 85, 50],
  Ready: ["Approved", 270, 120, 85, 175],
  Noted: ["Note saved", 470, 120, 85, 300],
  Sent: ["Paid", 680, 120, 85, 425],
  Done: ["Finished", 890, 120, 85, 550],
  Check: ["Restarted, checking", 370, 340, 275, 235],
  Down: ["Crashed", 570, 340, 275, 360],
  Quiet: ["Paid, no reply", 790, 340, 275, 485],
};

const map = { data: null, points: [], step: 0, timer: 0 };

function layout(dots) {
  const x = narrow.matches ? 3 : 1, gap = narrow.matches ? 24 : 32, groups = {};
  dots.forEach((dot, i) => (groups[dot.phase] ??= []).push(i));
  const points = [];
  for (const [phase, members] of Object.entries(groups)) {
    const rows = Math.ceil(members.length / 4);
    members.forEach((dot, i) => {
      const row = Math.floor(i / 4), inRow = Math.min(4, members.length - row * 4);
      points[dot] = [
        ZONES[phase][x] + (i % 4 - (inRow - 1) / 2) * gap,
        ZONES[phase][x + 1] + (row - (rows - 1) / 2) * gap,
      ];
    });
  }
  return points;
}

function curve([x1, y1], [x2, y2], bend = .14) {
  return `M${x1} ${y1}Q${(x1 + x2) / 2 + (y2 - y1) * bend} ${(y1 + y2) / 2 - (x2 - x1) * bend} ${x2} ${y2}`;
}

function drawMap() {
  const { dots, links, path } = map.data;
  const chart = $("chart"), small = narrow.matches, r = small ? 7 : 9;
  const points = map.points = layout(dots);
  chart.setAttribute("viewBox", small ? "0 0 360 600" : "0 50 970 340");
  chart.replaceChildren();
  // Several strands per move, like the woven lines on a banknote.
  for (const { from, to } of links) {
    const d = [.02, .06, .1, .14, .18, .22, .26].map((bend) => curve(points[from], points[to], bend)).join("");
    chart.append(svg("path", { class: "link", d }));
  }
  map.hops = path.map(({ to }, i) => svg("path", { class: "hop", pathLength: 1, d: curve(points[i ? path[i - 1].to : 0], points[to]) }));
  chart.append(...map.hops);
  dots.forEach((dot, i) => {
    chart.append(svg("circle", { class: dot.overpaid ? "dot bad" : "dot", cx: points[i][0], cy: points[i][1], r, style: `--n:${i}` }));
  });
  for (const [phase, [label, wx, wy, nx, ny]] of Object.entries(ZONES)) {
    if (!dots.some((dot) => dot.phase === phase)) continue;
    const text = svg("text", small ? { x: nx, y: ny - 32 } : { x: wx, y: wy - 46 });
    text.textContent = label;
    chart.append(text);
  }
  map.here = svg("circle", { class: "here", r: r + 6 });
  map.ripples = [0, 1, 2].map((i) => svg("circle", { class: "ripple", r: r + 6, style: `--n:${i}` }));
  if (path.length) chart.append(map.here, ...map.ripples);
  goTo(map.step);
}

function goTo(step) {
  const { path } = map.data;
  map.step = step;
  map.hops.forEach((hop, i) => hop.setAttribute("class", i < step ? "hop done" : "hop"));
  const [x, y] = map.points[step ? path[step - 1].to : 0];
  map.here.setAttribute("cx", x); map.here.setAttribute("cy", y);
  map.here.style.cx = `${x}px`; map.here.style.cy = `${y}px`;
  const landed = step > 0 && step === path.length;
  for (const ring of map.ripples) {
    ring.setAttribute("cx", x); ring.setAttribute("cy", y);
    ring.classList.toggle("on", landed);
  }
  [...$("steps").children].forEach(({ firstChild: button }, i) => {
    button.classList.toggle("done", i < step);
    if (i === step - 1) button.setAttribute("aria-current", "step"); else button.removeAttribute("aria-current");
  });
  const ends = [[$("previous"), step === 0, $("next")], [$("next"), step === path.length, $("previous")]];
  for (const [button, , other] of ends) button.disabled = other.disabled = false;
  for (const [button, atEnd, other] of ends) {
    // A disabled button drops keyboard focus, so hand it over first.
    if (atEnd && document.activeElement === button) other.focus();
    button.disabled = atEnd;
  }
}

function stop() {
  clearInterval(map.timer);
  map.timer = 0;
  $("play").textContent = "Play";
}
function play() {
  if (map.timer) return stop();
  goTo(map.step === map.data.path.length ? 1 : map.step + 1);
  if (map.step === map.data.path.length) return;
  $("play").textContent = "Pause";
  map.timer = setInterval(() => {
    goTo(map.step + 1);
    if (map.step === map.data.path.length) stop();
  }, 1200);
}

function showBug(ask, index) {
  stop();
  const data = map.data = ask("gate_map", index);
  map.step = 0;
  press($("bugs"), index);
  $("verdict").textContent = data.proved
    ? `Proved. All ${data.dots.length} situations checked, with up to ${data.faults} failures, and none pays the customer twice.`
    : data.path.length
      ? `Broken. The shortest way to pay twice takes ${data.path.length} steps.`
      : "Undecided. The checker did not finish, so this is not a proof.";
  $("path").hidden = !data.path.length;
  document.querySelector(".replay").classList.toggle("clean", !data.path.length);
  $("steps").replaceChildren(...data.path.map(({ text }, i) => {
    const button = el("button", { type: "button", onclick: () => { stop(); goTo(i + 1); } }, el("span", { textContent: text }));
    return el("li", {}, button);
  }));
  drawMap();
}

// ---- Start ----

load().then(({ ask, blood }) => {
  let clerks = null;
  try { clerks = Clerks.start($("scene"), blood, still); } catch (error) { console.error(error); }
  const lanes = [new Lane("plain", 0, clerks), new Lane("protected", 1, clerks)];
  $("tests").append(...TESTS.map(([name], i) => el("button", { type: "button", textContent: name, onclick: () => crashTest(ask, lanes, i) })));
  $("tests").children[1].classList.add("next"); // the one to try first
  $("bugs").append(...BUGS.map((name, i) => el("button", { type: "button", textContent: name, onclick: () => showBug(ask, i) })));
  $("previous").onclick = () => { stop(); goTo(map.step - 1); };
  $("next").onclick = () => { stop(); goTo(map.step + 1); };
  $("play").onclick = play;
  narrow.addEventListener("change", drawMap);
  showBug(ask, 1);
  crashTest(ask, lanes, 0);
}).catch((error) => {
  console.error(error);
  $("problem").textContent = location.protocol === "file:"
    ? "This page can’t load its rules from a file. Serve the folder instead, for example with: python3 -m http.server"
    : `The rules did not load (${error.message}). Build web/gate.wasm with the command in the README, then reload.`;
  $("problem").hidden = false;
});
