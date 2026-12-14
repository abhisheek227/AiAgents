import "dotenv/config";
import express from "express";
import { chatRoutes } from "./app/routes/chat.route.js";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const baseurl = process.env.BASEURL ?? "localhost";
app.use(express.json());


app.use('/', chatRoutes)


app.listen(port, () => {
  console.log(`AI Research Assistant running at http://${baseurl}:${port}`);
});
