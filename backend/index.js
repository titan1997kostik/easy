import { handleCleanRequest } from "./src/clean/handler.js";

export async function handler(event, context) {
  return handleCleanRequest(event, context);
}
