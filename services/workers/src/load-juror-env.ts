// Side-effect import for `pnpm juror`: loads `<repo>/juror.env` (JUROR.md) before `<repo>/.env`. Variables already set
// win, so the order is: shell env, then juror.env, then .env.
import { resolve } from "node:path";
import { REPO_ROOT } from "./db/index.js";
import { loadRepoEnv } from "./env.js";

loadRepoEnv(resolve(REPO_ROOT, "juror.env"));
