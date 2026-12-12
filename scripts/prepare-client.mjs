import process from "node:process";
import { prepareClient } from "./release-package-lib.mjs";
prepareClient(process.cwd(), "src");
