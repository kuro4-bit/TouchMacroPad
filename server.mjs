import { pathToFileURL } from "node:url";
import { start } from "./src/server.mjs";

export { createPad } from "./src/server.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
