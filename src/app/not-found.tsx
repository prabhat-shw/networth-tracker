import Link from "next/link";

/** Replaces Next's built-in 404, whose inline styles the CSP blocks (ADR-0122). */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link href="/" className="text-sm underline">
        ← Home
      </Link>
    </main>
  );
}
