import { setupServer } from "msw/node";
import { handlers } from "./handlers";

/** Node-side mock API, used by component tests via setup.ts. */
export const server = setupServer(...handlers);
