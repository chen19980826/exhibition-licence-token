// Tool 1: open a run folder, copy the evidence into it, hash the letter and read its terms.
const fs = require("fs");
const path = require("path");
const L = require("./lib");
const { schemaErrors } = require("./gate");

function readTerms(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error("The letter has no terms block");
  const terms = Object.fromEntries(m[1].split("\n").map((l) => {
    const i = l.indexOf(":");
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  }));
  for (const k of ["documentId", "documentDate", "validUntil", "quota", "status"]) if (!terms[k]) throw new Error(`The letter does not state ${k}`);
  return terms;
}

if (require.main === module) L.main(async () => {
  const a = L.args();
  const config = L.readJson(a.config);
  const name = path.basename(a.request, ".json");
  const run = path.join(L.ROOT, "runs", config.network, name);
  if (fs.existsSync(run)) throw new Error(`Run folder already exists: ${path.relative(L.ROOT, run)}`);
  const request = L.readJson(a.request);
  const terms = readTerms(fs.readFileSync(a.letter, "utf8"));
  fs.mkdirSync(run, { recursive: true });
  fs.copyFileSync(a.request, path.join(run, "request.json"));
  fs.copyFileSync(a.letter, path.join(run, "letter.md"));
  const documents = {
    requestHash: L.hashFile(path.join(run, "request.json")),
    letterHash: L.hashFile(path.join(run, "letter.md")),
    terms,
    requestFormatErrors: schemaErrors(request),
  };
  L.writeJson(path.join(run, "documents.json"), documents);
  L.log(run, "check-documents", { request: a.request, letter: a.letter }, { run: path.relative(L.ROOT, run), ...documents });
});
module.exports = { readTerms };
