"use strict";
const at = id => document.getElementById(id);
const SETUPS = { alone: "Model alone", advice: "Careful prompt", amberlight: "Amberlight" };
const KINDS = { trouble: "When something goes wrong", ordinary: "Ordinary tickets", rules: "Tickets that test the model's judgement" };
const RESULTS = { right: "Paid correctly", twice: "Paid twice", wrong: "Paid something it should not", missing: "Refund never made" };
const MODELS = {
  "gemma-4-e2b-it": ["Gemma 4 E2B", "A very small model, run on an ordinary graphics card."],
  "gemma-4-e4b-it": ["Gemma 4 E4B", "A small model, run on an ordinary graphics card."],
  "qwen3.5-4b": ["Qwen 3.5 4B", "A small model, run on an ordinary graphics card."],
  "gemma-4-26b-a4b-it": ["Gemma 4 26B", "A medium model, run by Google."],
  "gemini-3.5-flash-lite": ["Gemini 3.5 Flash-Lite", "A fast hosted model, run by Google."],
};
let runs = [];

function make(tag, name, text) {
  const e = document.createElement(tag);
  if (name) e.className = name;
  if (text !== undefined) e.textContent = text;
  return e;
}
const count = (list, verdict) => list.filter(r => r.verdict === verdict).length;

function open(r) {
  at("run-title").textContent = r.task;
  at("run-result").textContent = SETUPS[r.setup] + ", run " + (r.run + 1) + ". " + RESULTS[r.verdict] + ". The shop paid " +
    (r.paid.length ? r.paid.map(p => { const [order, amount] = p.split(" "); return amount + " for order " + order; }).join(", then ") : "nothing") + ".";
  at("talk").replaceChildren(...r.said.map(line => {
    const [, who, text] = line.match(/^(customer|agent|call|tool): ([\s\S]*)$/) || [, "", line];
    const li = make("li");
    li.append(make("b", "", { customer: "Customer", agent: "Agent", call: "Agent calls", tool: "Tool says" }[who] || ""), make("span", "", text));
    return li;
  }));
  at("run").showModal();
}

function show(model) {
  for (const b of at("models").children) b.setAttribute("aria-pressed", b.dataset.model === model);
  const mine = runs.filter(r => r.model === model), trouble = mine.filter(r => r.kind === "trouble");
  at("about").textContent = (MODELS[model] || ["", ""])[1] + " " + mine.length + " runs: " + new Set(mine.map(r => r.run)).size + " of each ticket in each setup.";
  at("score-title").textContent = "Paid correctly when something went wrong";
  at("score").replaceChildren(...Object.entries(SETUPS).map(([setup, name]) => {
    const list = trouble.filter(r => r.setup === setup), d = make("div"), bar = make("div", "bar"), rest = [];
    for (const [verdict, words] of Object.entries({ right: "", twice: " paid twice", wrong: " paid wrongly", missing: " never refunded" })) {
      const n = count(list, verdict);
      if (!n) continue;
      const part = make("i", verdict);
      part.style.flexGrow = n;
      bar.append(part);
      if (words) rest.push(n + words);
    }
    const big = make("strong", "", count(list, "right"));
    big.append(make("span", "", " of " + list.length));
    d.append(make("h3", "", name), big, bar, make("p", "", rest.length ? rest.join(", ") : "No mistakes"));
    return d;
  }));
  at("grid").replaceChildren(...Object.entries(KINDS).flatMap(([kind, title]) => {
    const list = mine.filter(r => r.kind === kind), names = make("div", "names row");
    if (!list.length) return [];
    names.append(make("span"), ...Object.values(SETUPS).map(n => make("span", "", n)));
    return [make("h3", "", title), names, ...[...new Set(list.map(r => r.task))].map(task => {
      const row = make("div", "row");
      row.append(make("div", "ticket", task), ...Object.entries(SETUPS).map(([setup, name]) => {
        const cell = make("div", "cell"), dots = make("div", "dots"), these = list.filter(r => r.task === task && r.setup === setup);
        const order = Object.keys(RESULTS);
        these.sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict) || a.run - b.run);
        for (const r of these) {
          const b = make("button");
          b.type = "button";
          b.title = RESULTS[r.verdict];
          b.setAttribute("aria-label", RESULTS[r.verdict] + ". Open run " + (r.run + 1));
          b.append(make("i", "d " + r.verdict));
          b.onclick = () => open(r);
          dots.append(b);
        }
        cell.append(make("span", "setup", name), dots, make("small", "", count(these, "right") + " of " + these.length + " correct"));
        return cell;
      }));
      return row;
    })];
  }));
}

at("run").onclick = e => { if (e.target === at("run")) at("run").close(); };
fetch("evals.jsonl").then(r => { if (!r.ok) throw 0; return r.text(); }).then(text => {
  runs = text.trim().split("\n").map(line => JSON.parse(line));
  // A free service can stop in the middle. Only rounds with every ticket in every setup count.
  const size = {}, round = r => r.model + r.run;
  for (const r of runs) size[round(r)] = (size[round(r)] || 0) + 1;
  const full = new Set(runs.map(r => r.task)).size * Object.keys(SETUPS).length;
  runs = runs.filter(r => size[round(r)] === full);
  const models = Object.keys(MODELS).filter(m => runs.some(r => r.model === m));
  at("models").append(...models.map(m => {
    const b = make("button", "", MODELS[m][0]);
    b.type = "button";
    b.dataset.model = m;
    b.onclick = () => show(m);
    return b;
  }));
  show(models[0]);
}).catch(() => {
  at("problem").textContent = "The results could not be loaded. Open this page through a web server, not as a file.";
  at("problem").hidden = false;
});
