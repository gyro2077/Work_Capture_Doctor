/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    session: import('./lib/server/session').SessionPayload | null;
  }
}
