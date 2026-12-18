// Minimal typing for the Node APIs the contrast tests use (avoids adding @types/node).
declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf-8"): string;
  export function writeFileSync(path: string, data: string, encoding: "utf-8"): void;
}
