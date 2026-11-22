import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { NextRequest } from "next/server";

export const AMIGO_COOKIE = "natal2026_session";

export const FAMILY = [
  { slug: "marcelo", name: "Marcelo" },
  { slug: "monize", name: "Monize" },
  { slug: "jhonatan", name: "Jhonatan" },
  { slug: "gregory", name: "Gregory" },
  { slug: "julia", name: "Júlia" },
  { slug: "zoe", name: "Zoe" },
  { slug: "zyan", name: "Zyan" },
] as const;

export type PersonRow = {
  id: string;
  slug: string;
  display_name: string;
  password_hash: string | null;
  fail_count: number;
  locked_until: Date | null;
  recipient_id: string | null;
  revealed_at: Date | null;
};

export type WishRow = {
  id: string;
  title: string;
  details: string | null;
  product_url: string | null;
  sort_order: number;
};

export const hashToken = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const digest = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${digest}`;
}

export function verifyPassword(password: string, saved: string | null) {
  if (!saved) return false;
  const [salt, digest] = saved.split(":");
  if (!salt || !/^[0-9a-f]{128}$/i.test(digest || "")) return false;
  try {
    const expected = Buffer.from(digest, "hex");
    const actual = scryptSync(password, salt, expected.length);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function personFromCookie(request: NextRequest) {
  const token = request.cookies.get(AMIGO_COOKIE)?.value || "";
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const digest = hashToken(token);
  const rows = await prisma.$queryRaw<PersonRow[]>`
    SELECT p.id, p.slug, p.display_name, p.password_hash, p.fail_count,
           p.locked_until, p.recipient_id, p.revealed_at
      FROM public.natal_2026_sessions s
      JOIN public.natal_2026_people p ON p.id = s.person_id
     WHERE s.token_hash = ${digest} AND s.expires_at > now()
     LIMIT 1
  `;
  return rows[0] ?? null;
}

const forbiddenPairs = new Set([
  "monize:jhonatan",
  "jhonatan:monize",
  "gregory:julia",
  "julia:gregory",
]);

export function validPair(giver: string, receiver: string) {
  return giver !== receiver && !forbiddenPairs.has(`${giver}:${receiver}`);
}

function shuffled<T>(input: T[]) {
  const out = input.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Complete matching is decided once, before anyone reveals a name.
// The randomized backtracking guarantees nobody becomes stranded at the end.
export function completeDraw(people: Array<{ slug: string }>) {
  const givers = shuffled(people.map((p) => p.slug));
  const receivers = people.map((p) => p.slug);
  const used = new Set<string>();
  const assignments = new Map<string, string>();

  function place(index: number): boolean {
    if (index >= givers.length) return true;
    const giver = givers[index];
    for (const receiver of shuffled(receivers.filter((p) => !used.has(p) && validPair(giver, p)))) {
      used.add(receiver);
      assignments.set(giver, receiver);
      if (place(index + 1)) return true;
      used.delete(receiver);
      assignments.delete(giver);
    }
    return false;
  }

  if (people.length !== 7 || !place(0)) {
    throw new Error("Não foi possível gerar um sorteio válido.");
  }
  return assignments;
}

export function externalUrl(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (raw.length > 750) throw new Error("O link deve ter até 750 caracteres.");
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
    if (url.username || url.password) throw new Error();
    return url.toString();
  } catch {
    throw new Error("Use um link válido começando com https://");
  }
}
