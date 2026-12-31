import { mountAssistant } from "../../assistant-mount.js";

await mountAssistant({ siteBase: new URL("./", import.meta.url).href, greeting: "I can list the sample dishes, filter them by dietary tag, and estimate a group dinner. Tags are sample labels, not medical advice." });
