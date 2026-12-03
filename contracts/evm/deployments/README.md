# Deployments

`<chainId>.json` is written by `script/Deploy.s.sol` (addresses of MockUSDC, the ERC-8183 kernel, AssayEvaluator and
the SpecLock hook, plus the deploy block). The jury runner, the juror node and the web app read these files.
`31337.json` (local anvil) is not committed.
