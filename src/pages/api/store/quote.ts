import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async () =>
  new Response(
    JSON.stringify({
      message: "Secure product checkout is being connected to Square. Your cart is saved; contact the studio to complete this order.",
    }),
    {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    }
  );
