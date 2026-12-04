import { handleCleanRequest } from "./src/clean/handler.js";

export const handler = (event, context) => handleCleanRequest(event, context);
