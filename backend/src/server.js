import { createServer } from "node:http";
import { handleCleanRequest } from "./clean/handler.js";

const port = Number(process.env.PORT || 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new RangeError("PORT must be a valid TCP port.");
}

const server = createServer(async (request, response) => {
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of request) {
      bytes += chunk.length;
      if (bytes > 8 * 1024) {
        response.writeHead(413, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "request_too_large" }));
        return;
      }
      chunks.push(chunk);
    }

    const rawBody = Buffer.concat(chunks).toString("utf8");
    let body;
    if (rawBody && request.headers["content-type"]?.includes("application/json")) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        response.writeHead(400, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "invalid_json" }));
        return;
      }
    }

    const result = await handleCleanRequest({
      httpMethod: request.method,
      path: request.url,
      headers: request.headers,
      body
    }, {
      token: process.env.YDB_ACCESS_TOKEN_CREDENTIALS
    });

    response.writeHead(result.statusCode, result.headers);
    response.end(result.body);
  } catch {
    response.writeHead(500, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ error: "internal_error" }));
  }
});

server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`Clean Easy 2.0 backend listening on 127.0.0.1:${port}\n`);
});
