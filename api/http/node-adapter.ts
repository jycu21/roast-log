import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Node's `http` and the handlers' `Request`/`Response`, bridged once.
 *
 * The REST handlers are written against the web platform's own types, which is
 * what makes them testable with nothing but `new Request(...)`. Node's server
 * speaks streams. This is the only place the two meet — used by both the
 * standalone server and the dev-server middleware, so there is one translation
 * and not two that disagree about, say, whether a body arrived.
 */

const bodilessMethods = new Set(["GET", "HEAD"]);

const readBody = (message: IncomingMessage): Promise<Buffer | null> => {
  if (bodilessMethods.has(message.method ?? "GET")) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    message.on("data", (chunk: Buffer) => chunks.push(chunk));
    message.on("end", () => resolve(Buffer.concat(chunks)));
    message.on("error", reject);
  });
};

export const toWebRequest = async (
  message: IncomingMessage,
  origin = "http://local.roast-log",
): Promise<Request> => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(message.headers)) {
    if (value === undefined) continue;
    for (const single of Array.isArray(value) ? value : [value])
      headers.append(name, single);
  }
  const body = await readBody(message);
  return new Request(new URL(message.url ?? "/", origin), {
    method: message.method ?? "GET",
    headers,
    // Bytes, not text: an artifact upload is a body of arbitrary octets and
    // decoding it as a string would corrupt every one of them.
    ...(body && body.byteLength > 0 ? { body: new Uint8Array(body) } : {}),
  });
};

export const writeWebResponse = async (
  response: Response,
  target: ServerResponse,
): Promise<void> => {
  target.statusCode = response.status;
  response.headers.forEach((value, name) => target.setHeader(name, value));
  const body = response.body === null ? null : await response.arrayBuffer();
  target.end(body === null ? undefined : Buffer.from(body));
};
