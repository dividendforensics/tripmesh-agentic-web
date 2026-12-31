import { mountAssistant } from "../../assistant-mount.js";

await mountAssistant({ siteBase: new URL("./", import.meta.url).href, greeting: "I can compare the sample rooms, check which fit your group, and work out a simulated hold code. Nothing here is a real booking." });
