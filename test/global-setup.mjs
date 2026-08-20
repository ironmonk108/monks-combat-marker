import { ensureModuleSymlink, ensureWorld, ensureServer } from "./helpers/foundry.mjs";

export default async function globalSetup() {
  ensureModuleSymlink();
  ensureWorld();
  await ensureServer();
}
