import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  AMIGO_COOKIE,
  completeDraw,
  externalUrl,
  hashPassword,
  hashToken,
  personFromCookie,
  verifyPassword,
  type PersonRow,
  type WishRow,
} from "@/lib/amigo-secreto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (value: unknown, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });

const fail = (error: string, status = 400) => json({ error }, status);

function serverError(error: unknown) {
  console.error("[amigo-secreto]", error);
  const message = String((error as { message?: string })?.message || "");
  if (/natal_2026_|does not exist|42P01/.test(message)) {
    return fail("O banco do Amigo Secreto ainda não foi preparado. Execute o SQL do pacote.", 503);
  }
  return fail("Não foi possível concluir. Tente novamente.", 500);
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(AMIGO_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

async function getState(request: NextRequest) {
  const person = await personFromCookie(request);
  if (!person) return { loggedIn: false };

  const wishes = await prisma.$queryRaw<WishRow[]>`
    SELECT id, title, details, product_url, sort_order
      FROM public.natal_2026_wishes
     WHERE person_id = CAST(${person.id} AS uuid)
     ORDER BY sort_order ASC
  `;

  const status = await prisma.$queryRaw<Array<{ total: number; revealed: number }>>`
    SELECT count(*)::int AS total, count(revealed_at)::int AS revealed
      FROM public.natal_2026_people
  `;

  let recipient: { name: string; wishes: WishRow[] } | null = null;
  if (person.recipient_id && person.revealed_at) {
    const r = await prisma.$queryRaw<Array<{ display_name: string }>>`
      SELECT display_name FROM public.natal_2026_people
       WHERE id = CAST(${person.recipient_id} AS uuid) LIMIT 1
    `;
    if (r.length) {
      const receiverWishes = await prisma.$queryRaw<WishRow[]>`
        SELECT id, title, details, product_url, sort_order
          FROM public.natal_2026_wishes
         WHERE person_id = CAST(${person.recipient_id} AS uuid)
         ORDER BY sort_order ASC
      `;
      recipient = { name: r[0].display_name, wishes: receiverWishes };
    }
  }

  return {
    loggedIn: true,
    me: { name: person.display_name, slug: person.slug, revealed: !!person.revealed_at },
    recipient,
    wishes,
    status: status[0] || { total: 7, revealed: 0 },
  };
}

export async function GET(request: NextRequest) {
  try {
    return json(await getState(request));
  } catch (error) {
    return serverError(error);
  }
}

type PostBody = {
  action?: string;
  name?: string;
  password?: string;
  currentPassword?: string;
  newPassword?: string;
  wishes?: unknown;
};

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origem não permitida.", 403);
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return fail("Envie JSON.", 415);
  }

  let body: PostBody;
  try {
    body = await request.json();
  } catch {
    return fail("Dados inválidos.");
  }

  try {
    const action = String(body.action || "");

    if (action === "login") {
      const slug = String(body.name || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!/^[a-z]{3,20}$/.test(slug) || !password || password.length > 100) {
        return fail("Selecione seu nome e informe sua senha.");
      }
      const records = await prisma.$queryRaw<PersonRow[]>`
        SELECT id, slug, display_name, password_hash, fail_count,
               locked_until, recipient_id, revealed_at
          FROM public.natal_2026_people WHERE slug = ${slug} LIMIT 1
      `;
      const person = records[0];
      if (!person || !person.password_hash) return fail("Nome ou senha inválidos.", 401);
      if (person.locked_until && new Date(person.locked_until).getTime() > Date.now()) {
        return fail("Muitas tentativas. Tente novamente após 15 minutos.", 429);
      }
      if (!verifyPassword(password, person.password_hash)) {
        await prisma.$executeRaw`
          UPDATE public.natal_2026_people
             SET fail_count = fail_count + 1,
                 locked_until = CASE WHEN fail_count + 1 >= 5
                                      THEN now() + interval '15 minutes'
                                      ELSE NULL END
           WHERE id = CAST(${person.id} AS uuid)
        `;
        return fail("Nome ou senha inválidos.", 401);
      }
      await prisma.$executeRaw`
        UPDATE public.natal_2026_people
           SET fail_count = 0, locked_until = NULL
         WHERE id = CAST(${person.id} AS uuid)
      `;
      const token = randomBytes(32).toString("hex");
      const digest = hashToken(token);
      await prisma.$executeRaw`
        INSERT INTO public.natal_2026_sessions (token_hash, person_id, expires_at)
        VALUES (${digest}, CAST(${person.id} AS uuid), now() + interval '30 days')
      `;
      const response = json({ success: true });
      setSessionCookie(response, token);
      return response;
    }

    if (action === "logout") {
      const token = request.cookies.get(AMIGO_COOKIE)?.value;
      if (token && /^[a-f0-9]{64}$/.test(token)) {
        await prisma.$executeRaw`
          DELETE FROM public.natal_2026_sessions WHERE token_hash = ${hashToken(token)}
        `;
      }
      const response = json({ success: true });
      response.cookies.delete(AMIGO_COOKIE);
      return response;
    }

    const person = await personFromCookie(request);
    if (!person) return fail("Sua sessão expirou. Entre novamente.", 401);

    if (action === "draw") {
      await prisma.$transaction(async (tx) => {
        const people = await tx.$queryRaw<PersonRow[]>`
          SELECT id, slug, display_name, recipient_id, revealed_at,
                 password_hash, fail_count, locked_until
          FROM public.natal_2026_people
          ORDER BY slug
          FOR UPDATE
        `;
        if (people.length !== 7) throw new Error("Os sete participantes devem estar cadastrados.");

        const assignedCount = people.filter((p) => !!p.recipient_id).length;
        if (assignedCount !== 0 && assignedCount !== 7) {
          throw new Error("Sorteio incompleto. Não é seguro refazer automaticamente.");
        }
        if (assignedCount === 0) {
          const result = completeDraw(people);
          for (const giver of people) {
            const receiver = people.find((p) => p.slug === result.get(giver.slug));
            if (!receiver) throw new Error("Sorteio inválido.");
            await tx.$executeRaw`
              UPDATE public.natal_2026_people
                 SET recipient_id = CAST(${receiver.id} AS uuid)
               WHERE id = CAST(${giver.id} AS uuid)
                 AND recipient_id IS NULL
            `;
          }
        }
        await tx.$executeRaw`
          UPDATE public.natal_2026_people
             SET revealed_at = COALESCE(revealed_at, now())
           WHERE id = CAST(${person.id} AS uuid)
        `;
      });
      return json({ success: true });
    }

    if (action === "saveWishes") {
      if (!Array.isArray(body.wishes) || body.wishes.length > 10) {
        return fail("Você pode cadastrar até 10 presentes.");
      }
      const wishes: Array<{ title: string; details: string | null; url: string | null }> = [];
      for (const item of body.wishes) {
        if (!item || typeof item !== "object") return fail("Presente inválido.");
        const value = item as Record<string, unknown>;
        const title = String(value.title ?? "").trim();
        const details = String(value.details ?? "").trim();
        if (!title || title.length > 120 || details.length > 300) {
          return fail("Informe o nome do presente (até 120 caracteres) e uma descrição de até 300.");
        }
        const url = externalUrl(value.url);
        wishes.push({ title, details: details || null, url });
      }
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          DELETE FROM public.natal_2026_wishes WHERE person_id = CAST(${person.id} AS uuid)
        `;
        for (let i = 0; i < wishes.length; i++) {
          const item = wishes[i];
          await tx.$executeRaw`
            INSERT INTO public.natal_2026_wishes
              (person_id, sort_order, title, details, product_url)
            VALUES
              (CAST(${person.id} AS uuid), ${i}, ${item.title}, ${item.details}, ${item.url})
          `;
        }
      });
      return json({ success: true });
    }

    if (action === "changePassword") {
      const current = String(body.currentPassword || "");
      const next = String(body.newPassword || "");
      if (!verifyPassword(current, person.password_hash)) {
        return fail("A senha atual está incorreta.", 401);
      }
      if (next.length < 6 || next.length > 80) {
        return fail("Sua nova senha deve ter entre 6 e 80 caracteres.");
      }
      await prisma.$executeRaw`
        UPDATE public.natal_2026_people
           SET password_hash = ${hashPassword(next)}
         WHERE id = CAST(${person.id} AS uuid)
      `;
      const token = request.cookies.get(AMIGO_COOKIE)?.value || "";
      if (/^[a-f0-9]{64}$/.test(token)) {
        await prisma.$executeRaw`
          DELETE FROM public.natal_2026_sessions
           WHERE person_id = CAST(${person.id} AS uuid)
             AND token_hash <> ${hashToken(token)}
        `;
      }
      return json({ success: true });
    }

    return fail("Ação não reconhecida.");
  } catch (error) {
    if (error instanceof Error &&
      /Sorteio incompleto|sete participantes|Sorteio inválido|Não foi possível gerar|Use um link válido|O link deve/.test(error.message)
    ) return fail(error.message);
    return serverError(error);
  }
}
