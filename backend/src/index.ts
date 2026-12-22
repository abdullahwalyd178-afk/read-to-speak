import { createApp } from "./app.js";
import { JsonStore } from "./store.js";
const port = Number(process.env.PORT ?? 4000);
createApp(new JsonStore()).listen(port, () => console.log(`Fluency Path API on http://localhost:${port}`));
