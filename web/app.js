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
  return (name, ...args) => {
    const length = blood[name](at, ROOM, ...args) >>> 0;
    if (!length) throw new Error(`${name} returned nothing`);
    const text = new TextDecoder().decode(new Uint8Array(blood.memory.buffer, at, length));
    // Blood prints enum names in full: "Phase.Sent".
    return JSON.parse(text, (_, v) => typeof v === "string" ? v.replace(/^(Phase|Event)\./, "") : v);
  };
}

// ---- Crash test ----

const TESTS = [
  ["No failure", "Nothing breaks, so both agents pay once. The difference only shows when something fails."],
  ["Kill the server", "The server dies right after the money leaves. The plain agent wakes up with no memory and pays again. The protected agent finds its note and asks the bank first."],
  ["Drop the bank’s reply", "The payment works, but the bank’s answer never arrives. The plain agent takes silence as failure and pays again. The protected agent asks the bank."],
  ["Approve 3 days late", "While the approval waits, a colleague pays the refund by hand. The plain agent trusts the old approval and pays anyway. The protected agent checks the order again."],
  ["Retry storm", "The same request arrives three more times. The plain agent pays every time. The protected agent recognises it and pays once."],
];
const HITS = { Crash: "Server killed", PayLost: "Reply lost", Repeat: "Same request again", PaidByHand: "Paid by hand" };
// Where the sled stands. `Down` is absent: a crashed sled stays where it stopped.
const PLACE = { Ask: 0, Ready: 1, Noted: 2, Check: 2, Sent: 3, Quiet: 3, Done: 4 };

const SLED = `
  <svg class="sled" viewBox="0 0 96 88" aria-hidden="true">
    <path class="ink body" stroke-width="3" d="M4 66H84L92 74V79H4Z"/>
    <circle class="solid" cx="20" cy="82" r="6"/><circle class="solid" cx="74" cy="82" r="6"/>
    <path class="ink" fill="none" stroke-width="6" stroke-linecap="round" d="M20 28 27 63H48"/>
    CAGE
    <g class="dummy">
      <path class="ink" fill="none" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" d="M33 38 36 58H56L64 66"/>
      <path class="ink" fill="none" stroke-width="5" stroke-linecap="round" d="M35 42 48 50 60 44"/>
      <use href="#target" x="20" y="6" width="28" height="28"/>
      BELT
    </g>
  </svg>`;
const CAGE = `<path class="ink" fill="none" stroke-width="3.5" d="M10 66V12Q10 3 19 3H54Q61 3 64 9L82 66"/>`;
const BELT = `<path fill="none" stroke="#ffc814" stroke-width="4" d="M31 36 44 60"/>`;

class Lane {
  constructor(name) {
    this.root = document.querySelector(`[data-lane=${name}]`);
    const safe = name === "protected";
    this.track = el("div", { className: "track" });
    this.track.setAttribute("aria-hidden", "true");
    this.track.innerHTML = `<div class="tape"></div>${SLED.replace("CAGE", safe ? CAGE : "").replace("BELT", safe ? BELT : "")}<div class="barrier"></div>`;
    this.flag = el("div", { className: "flag" });
    this.stops = ["Approve", "Note", "Pay", "Save"].map((text, i) => {
      const stop = el("span", { className: "stop", textContent: text });
      stop.style.setProperty("--i", i + 1);
      return stop;
    });
    this.track.append(this.flag, ...this.stops);
    this.total = el("div", { className: "total" });
    this.notes = el("div", { className: "notes", ariaHidden: "true" });
    this.result = el("p", { className: "result" });
    this.result.setAttribute("aria-live", "polite");
    this.events = el("ol", { className: "events" });
    this.root.append(
      this.track,
      el("div", { className: "money" }, el("p", { className: "received", textContent: "The customer receives" }), this.total, this.notes, this.result),
      el("details", { className: "log", open: !narrow.matches }, el("summary", { textContent: "What happened" }), this.events),
    );
    this.reset();
  }
  reset() {
    this.root.classList.remove("hit", "down", "over");
    this.track.style.setProperty("--at", 0);
    this.stops.forEach((s) => s.classList.remove("on"));
    this.paid = 0;
    this.total.textContent = money(0);
    this.notes.replaceChildren();
    this.events.replaceChildren();
    this.result.textContent = "";
  }
  show(frame) {
    const { classList } = this.root;
    classList.remove("hit");
    if (frame.fault) {
      this.flag.textContent = HITS[frame.event];
      void this.track.offsetWidth; // restarts the jolt when failures come back to back
      classList.add("hit");
    }
    classList.toggle("down", frame.phase === "Down");
    if (frame.phase in PLACE) {
      const at = PLACE[frame.phase];
      this.track.style.setProperty("--at", at);
      this.stops.forEach((s, i) => s.classList.toggle("on", i + 1 === at));
    }

    const paid = frame.agent_payments + frame.hand_payments;
    const row = el("li", { className: frame.fault ? "fault" : "" }, el("span", { textContent: frame.text }));
    if (paid > this.paid) {
      const extra = paid > 1 ? " extra" : "";
      this.notes.append(el("div", { className: `note new${extra}`, textContent: money(1) }));
      row.append(el("span", { className: `paid${extra}`, textContent: "+" + money(1) }));
    }
    if (frame.note) row.append(el("small", { textContent: frame.note }));
    this.events.append(row);
    this.paid = paid;
    this.total.textContent = money(paid);
    classList.toggle("over", paid > 1);
  }
  finish() {
    this.root.classList.remove("hit");
    this.result.textContent = this.paid > 1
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
  $("why").textContent = TESTS[index][1];
  lanes.forEach((lane) => lane.reset());
  const box = $("lanes").getBoundingClientRect();
  if (box.top > innerHeight * .6 || box.top < 0) {
    $("lanes").scrollIntoView({ behavior: still.matches ? "auto" : "smooth" });
  }
  await wait(350);
  for (let i = 0; i < Math.max(runs[0].length, runs[1].length); i++) {
    if (mine !== turn) return;
    lanes.forEach((lane, k) => {
      if (runs[k][i]) lane.show(runs[k][i]);
      else if (runs[k].length === i) lane.finish();
    });
    await wait(runs.some((r) => r[i]?.fault) ? 950 : 700);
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

function curve([x1, y1], [x2, y2]) {
  const bend = .14;
  return `M${x1} ${y1}Q${(x1 + x2) / 2 + (y2 - y1) * bend} ${(y1 + y2) / 2 - (x2 - x1) * bend} ${x2} ${y2}`;
}

function drawMap() {
  const { dots, links, path } = map.data;
  const chart = $("chart"), small = narrow.matches, r = small ? 7 : 9;
  const points = map.points = layout(dots);
  chart.setAttribute("viewBox", small ? "0 0 360 600" : "0 50 970 340");
  chart.replaceChildren();
  for (const { from, to } of links) chart.append(svg("path", { class: "link", d: curve(points[from], points[to]) }));
  map.hops = path.map(({ to }, i) => svg("path", { class: "hop", d: curve(points[i ? path[i - 1].to : 0], points[to]) }));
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
  if (path.length) chart.append(map.here);
  goTo(map.step);
}

function goTo(step) {
  const { path } = map.data;
  map.step = step;
  map.hops.forEach((hop, i) => hop.setAttribute("class", i < step ? "hop done" : "hop"));
  const [x, y] = map.points[step ? path[step - 1].to : 0];
  map.here.setAttribute("cx", x); map.here.setAttribute("cy", y);
  map.here.style.cx = `${x}px`; map.here.style.cy = `${y}px`;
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

load().then((ask) => {
  const lanes = [new Lane("plain"), new Lane("protected")];
  $("tests").append(...TESTS.map(([name], i) => el("button", { type: "button", textContent: name, ariaPressed: "false", onclick: () => crashTest(ask, lanes, i) })));
  $("bugs").append(...BUGS.map((name, i) => el("button", { type: "button", textContent: name, onclick: () => showBug(ask, i) })));
  $("previous").onclick = () => { stop(); goTo(map.step - 1); };
  $("next").onclick = () => { stop(); goTo(map.step + 1); };
  $("play").onclick = play;
  narrow.addEventListener("change", drawMap);
  showBug(ask, 1);
}).catch((error) => {
  console.error(error);
  $("problem").textContent = location.protocol === "file:"
    ? "This page can’t load its rules from a file. Serve the folder instead, for example with: python3 -m http.server"
    : `The rules did not load (${error.message}). Build web/gate.wasm with the command in the README, then reload.`;
  $("problem").hidden = false;
});
