require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
const path = require("path");
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");

// Use the compiler pinned in package-lock.json, so tests need no compiler download.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args, hre, runSuper) => {
  if (args.solcVersion !== "0.8.28") return runSuper();
  return {
    compilerPath: path.join(__dirname, "node_modules/solc/soljson.js"),
    isSolcJs: true,
    version: "0.8.28",
    longVersion: require("solc").version().replace(".Emscripten.clang", ""),
  };
});

module.exports = {
  // The local rehearsal clock starts on 30 December 2026, inside the dated evidence window.
  networks: { hardhat: { initialDate: process.env.LOCAL_START || undefined } },
  solidity: {
    version: "0.8.28",
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun" },
  },
};
