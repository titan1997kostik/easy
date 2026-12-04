import { handleRequest } from "./src/handler.js";

export async function handler(event, context) {
  return handleRequest(event, context);
}
