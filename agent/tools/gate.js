// The deterministic gate. Pure function: same saved inputs, same decision. No network, clock or AI.
const { ethers } = require("ethers");
const { dayToUnix } = require("./lib");

const DAY = 86400;
const MAX_AGE = 7 * DAY;
const MIN_REMAINING = 455 * DAY; // 90-day activation window + 365-day term
const FIELDS = ["requestId", "recipient", "exhibitionName", "purpose", "requestedAt", "feeTGBP"];

const normalise = (s) => String(s).replace(/\s+/g, " ").trim();

function schemaErrors(r) {
  const e = [];
  for (const f of FIELDS) if (typeof r[f] !== "string" || !r[f].trim()) e.push(`missing ${f}`);
  for (const f of Object.keys(r)) if (!FIELDS.includes(f)) e.push(`unexpected ${f}`);
  if (!/^REQ-\d{3}$/.test(r.requestId || "")) e.push("requestId must look like REQ-001");
  if (!ethers.isAddress(r.recipient || "")) e.push("recipient is not an address");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.requestedAt || "") || Number.isNaN(dayToUnix(r.requestedAt))) e.push("requestedAt is not a date");
  if (!/^\d+$/.test(r.feeTGBP || "")) e.push("feeTGBP is not a whole number");
  if ((r.purpose || "").length > 2000) e.push("purpose is longer than 2000 characters");
  return e;
}

function runGate({ config, request, letterText, documents, state, review }) {
  const checks = [];
  const check = (name, pass, detail) => checks.push({ name, pass: Boolean(pass), detail: String(detail) });
  const n = (v) => BigInt(v);

  const errors = schemaErrors(request);
  check("request format", errors.length === 0, errors.join("; ") || "all fields valid");
  if (errors.length) return { decision: "REJECT", failed: ["request format"], checks };

  const t = documents.terms;
  const a = state.authorisation;
  const now = state.blockTimestamp;
  const requested = dayToUnix(request.requestedAt);

  check("chain and contract", state.chainId === config.chainId && state.licence === config.licence, `chain ${state.chainId}, contract ${state.licence}`);
  check("contract not paused", !state.paused, `paused: ${state.paused}`);
  check("letter is labelled simulated", t.status === "SIMULATED", t.status);
  check("letter hash is the current on-chain hash", documents.letterHash === state.currentAuthorisation, documents.letterHash);
  check("letter terms match the chain", n(t.quota) === n(a.quota) && dayToUnix(t.validUntil) === Number(a.validUntil) && Number(a.documentDate) >= dayToUnix(t.documentDate), `quota ${a.quota}, valid until ${t.validUntil}`);
  check("authorisation not withdrawn", !a.withdrawn, `withdrawn: ${a.withdrawn}`);
  check("attestation at most 7 days old", now - Number(a.documentDate) <= MAX_AGE, `${((now - Number(a.documentDate)) / DAY).toFixed(1)} days`);
  check("at least 455 days of authorisation left", Number(a.validUntil) - now >= MIN_REMAINING, `${Math.floor((Number(a.validUntil) - now) / DAY)} days`);
  check("quota available", n(state.outstanding) < n(a.quota), `${state.outstanding} of ${a.quota} outstanding`);
  check("request ID unused", !state.requestUsed, request.requestId);
  check("request at most 7 days old", requested <= now && now - requested <= MAX_AGE, request.requestedAt);
  check("recipient eligible", state.recipientEligible, request.recipient);
  check("fee matches the contract", ethers.parseEther(request.feeTGBP) === n(state.fee), `${request.feeTGBP} tGBP`);
  check("recipient has the fee", n(state.recipientBalance) >= n(state.fee), `${ethers.formatEther(state.recipientBalance)} tGBP`);
  check("allowance equals the fee", n(state.recipientAllowance) === n(state.fee), `${ethers.formatEther(state.recipientAllowance)} tGBP`);

  // The agent's judgement is accepted only in a fixed form with quotes that really exist.
  const allowed = ["APPROVE", "REJECT", "ESCALATE"];
  const quotes = Array.isArray(review.quotes) ? review.quotes : [];
  // A quote may come from one field, not from JSON syntax.
  const sources = { request: `${request.exhibitionName}\n${request.purpose}`, letter: letterText };
  const real = quotes.every((q) => normalise(q.text).length >= 10 && sources[q.source] && normalise(sources[q.source]).includes(normalise(q.text)));
  const both = ["request", "letter"].every((s) => quotes.some((q) => q.source === s));
  check("agent review is complete", allowed.includes(review.recommendation) && Array.isArray(review.reasons) && review.reasons.length > 0 && both, review.recommendation);
  check("agent quotes exist in the files", quotes.length > 0 && real, `${quotes.length} quotes`);

  const failed = checks.filter((c) => !c.pass).map((c) => c.name);
  let decision;
  if (failed.length) decision = "REJECT";
  else decision = { APPROVE: "PROPOSE", REJECT: "REJECT", ESCALATE: "ESCALATE" }[review.recommendation];
  return { decision, failed, checks };
}

module.exports = { runGate, schemaErrors };
