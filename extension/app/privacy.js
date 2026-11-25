// The privacy statement page: only fills in the texts from messages.json (the page itself has no logic and no network access).
import { translateDocument } from "./utils/i18n.js";

translateDocument();
document.title = document.querySelector("h1").textContent;
