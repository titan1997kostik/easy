import { createServer } from "node:http";
import { handleRequest } from "./handler.js";

const port = Number(process.env.PORT || 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new RangeError("PORT must be a valid TCP port.");
}

const server = createServer(async (request, response) => {
  const result = await handleRequest({
    httpMethod: request.method,
    path: request.url,
    headers: request.headers
  }, {
    token: process.env.YDB_ACCESS_TOKEN_CREDENTIALS
  });

  response.writeHead(result.statusCode, result.headers);
  response.end(result.body);
});

server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`Easy 2.0 YDB backend listening on 127.0.0.1:${port}\n`);
});
