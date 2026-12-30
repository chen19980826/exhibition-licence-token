// Export ABIs for the review tools and single-file sources for Remix and Etherscan.
const fs = require("fs");
const { execFileSync } = require("child_process");
const cli = "node_modules/hardhat/internal/cli/cli.js";
execFileSync("node", [cli, "compile"], { stdio: "inherit" });
for (const c of ["ExhibitionLicence", "TestGBP"]) {
  const a = JSON.parse(fs.readFileSync(`artifacts/contracts/${c}.sol/${c}.json`));
  fs.writeFileSync(`agent/abi/${c}.json`, JSON.stringify(a.abi, null, 1) + "\n");
  execFileSync("node", [cli, "flatten", `contracts/${c}.sol`, "--output", `remix/${c}.flat.sol`], { stdio: "ignore" });
}
console.log("Wrote agent/abi and remix/*.flat.sol");
