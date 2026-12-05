#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { canonical, digest } from "../src/canonical.mjs";
import { ROOT, evaluate } from "../src/evaluate.mjs";
import { checkInput } from "../src/input.mjs";
import { renderReport } from "../src/report.mjs";
import { validate } from "../src/validate.mjs";

const USAGE = `usage:
  rdl evaluate [--input FILE]... [--recording FILE]... [--expect-adapter ID]... [--out DIR] [--quiet]
      defaults: --input fixtures/inputs/*.json, --recording recordings/*.json, --out out
  rdl validate FILE        validate an input, adapter recording or decision receipt
  rdl digest FILE          print the canonical sha256 of a JSON file
  rdl report RECEIPT       print the markdown report for a receipt`;

function parse(argv) {
  const opts = { input: [], recording: [], "expect-adapter": [], out: null, quiet: false, _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--quiet") opts.quiet = true;
    else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (!(key in opts) || i + 1 >= argv.length) throw new Error(`unknown or incomplete option ${arg}`);
      if (Array.isArray(opts[key])) opts[key].push(argv[++i]); else opts[key] = argv[++i];
    } else opts._.push(arg);
  }
  return opts;
}

const jsonFiles = dir => existsSync(dir) ? readdirSync(dir).filter(name => name.endsWith(".json")).sort().map(name => join(dir, name)) : [];
const readJson = path => JSON.parse(readFileSync(path, "utf8"));
const stableJson = value => `${JSON.stringify(JSON.parse(canonical(value)), null, 2)}\n`;

function main(argv) {
  const [command, ...rest] = argv;
  const opts = parse(rest);
  if (command === "evaluate") {
    const inputPaths = opts.input.length ? opts.input : jsonFiles(resolve(ROOT, "fixtures/inputs"));
    const recordingPaths = opts.recording.length ? opts.recording : jsonFiles(resolve(ROOT, "recordings"));
    const expectAdapters = opts["expect-adapter"].length ? opts["expect-adapter"] : ["deepsearcher"];
    const receipt = evaluate({ inputPaths, recordingPaths, expectAdapters });
    const errors = validate("decision-receipt", receipt);
    if (errors.length) throw new Error(`receipt failed its own schema: ${errors.join("; ")}`);
    const outDir = resolve(opts.out ?? resolve(ROOT, "out"));
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "decision-receipt.json"), stableJson(receipt));
    writeFileSync(join(outDir, "decision-report.md"), renderReport(receipt));
    if (!opts.quiet) {
      console.log(`evidence: ${receipt.evidence}; baseline: ${receipt.baseline}; passed: ${receipt.passed}`);
      for (const method of receipt.methods) {
        const m = method.metrics;
        console.log(`${method.id.padEnd(12)} recall ${m.eligible_recall.hits}/${m.eligible_recall.denominator}  wrong-scope ${m.final_wrong_scope_selections}  false ${m.false_answers}  correct-holds ${m.correct_holds}  wrong-holds ${m.wrong_holds}  missed ${m.missed_answers}  unavailable ${m.unavailable_cases}`);
      }
      for (const rec of receipt.recommendations) console.log(`recommendation ${rec.candidate}: ${rec.verdict}`);
      for (const item of receipt.sensitivity) console.log(`sensitivity ${item.candidate} ${item.variant}: ${item.verdict} (recall ${item.metrics.eligible_recall.hits}/${item.metrics.eligible_recall.denominator}, false ${item.metrics.false_answers}, correct answers ${item.metrics.correct_answers})`);
      console.log(`receipt digest ${receipt.digest}`);
    }
    return receipt.passed ? 0 : 1;
  }
  if (command === "validate") {
    const value = readJson(opts._[0]);
    const kind = { "retrieval-decision-lab/input@1": "input", "retrieval-decision-lab/adapter-recording@1": "adapter-recording", "retrieval-decision-lab/decision-receipt@1": "decision-receipt" }[value.format];
    if (!kind) { console.error(`unknown format ${JSON.stringify(value.format)}`); return 2; }
    const errors = kind === "input" ? checkInput(value) : validate(kind, value);
    if (kind === "decision-receipt" && !errors.length) {
      const { digest: claimed, ...body } = value;
      if (digest(body) !== claimed) errors.push("digest does not match receipt body");
    }
    if (errors.length) { console.error(errors.join("\n")); return 1; }
    console.log(`valid ${kind}`);
    return 0;
  }
  if (command === "digest") { console.log(digest(readJson(opts._[0]))); return 0; }
  if (command === "report") { process.stdout.write(renderReport(readJson(opts._[0]))); return 0; }
  console.error(USAGE);
  return command ? 2 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
