/**
 * Gera senhas iniciais individuais dos sete participantes (uma única vez).
 * Rode APÓS executar sql/amigo-secreto-2026.sql no Supabase.
 * Não redefine senhas nem sorteios quando executado novamente.
 * Para recuperar UM acesso: npx tsx scripts/amigo-secreto/preparar.ts --redefinir gregory
 */
import { config } from "dotenv";
import { randomInt } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

config({ path: ".env.local", override: false });
config({ path: ".env", override: false });

const FAMILIA = [
  { slug: "marcelo", name: "Marcelo" },
  { slug: "monize", name: "Monize" },
  { slug: "jhonatan", name: "Jhonatan" },
  { slug: "gregory", name: "Gregory" },
  { slug: "julia", name: "Júlia" },
  { slug: "zoe", name: "Zoe" },
  { slug: "zyan", name: "Zyan" },
];

function newCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join("");
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL não está definido. Verifique o .env.local do projeto. NÃO compartilhe esse arquivo.");
  }

  const { prisma } = await import("../../lib/prisma");
  const { hashPassword } = await import("../../lib/amigo-secreto");

  const resetIndex = process.argv.indexOf("--redefinir");
  const resetName = resetIndex >= 0 ? String(process.argv[resetIndex + 1] || "").trim().toLowerCase() : "";
  if (resetIndex >= 0 && !FAMILIA.some((p) => p.slug === resetName)) {
    throw new Error("Use --redefinir seguido de um nome: marcelo, monize, jhonatan, gregory, julia, zoe, zyan.");
  }

  try {
    const people = await prisma.$queryRaw<
      Array<{ id: string; slug: string; password_hash: string | null }>
    >`SELECT id, slug, password_hash FROM public.natal_2026_people ORDER BY slug`;

    if (people.length !== 7 || FAMILIA.some((p) => !people.find((r) => r.slug === p.slug))) {
      throw new Error("Esperava sete participantes. Execute primeiro o SQL do pacote e confira se o banco está correto.");
    }

    const delivered: Array<{ name: string; password: string }> = [];
    for (const person of FAMILIA) {
      const record = people.find((p) => p.slug === person.slug)!;
      if (record.password_hash && resetName !== person.slug) continue;
      if (resetName && resetName !== person.slug) continue;
      const password = newCode();
      await prisma.$executeRaw`
        UPDATE public.natal_2026_people
           SET password_hash = ${hashPassword(password)},
               fail_count = 0,
               locked_until = NULL
         WHERE id = CAST(${record.id} AS uuid)
      `;
      if (resetName) {
        await prisma.$executeRaw`
          DELETE FROM public.natal_2026_sessions WHERE person_id = CAST(${record.id} AS uuid)
        `;
      }
      delivered.push({ name: person.name, password });
    }

    if (delivered.length === 0) {
      console.log("As sete senhas já foram configuradas. Nenhum dado foi alterado.");
      console.log("Para redefinir somente uma: npx tsx scripts/amigo-secreto/preparar.ts --redefinir gregory");
      return;
    }

    const header = "AMIGO SECRETO NATAL 2026 - ACESSOS PRIVADOS\n";
    const content = header +
      "Envie APENAS a senha individual de cada pessoa. Não compartilhe este arquivo com a família.\n" +
      "Endereço após deploy: https://zentra-pmg.vercel.app/amigo-secreto\n\n" +
      delivered.map((p) => `${p.name}: ${p.password}`).join("\n") + "\n\n" +
      "Guarde este arquivo em lugar privado; apague após distribuir os acessos.\n";
    console.log("\n" + content);

    const candidates = [
      process.env.OneDrive ? join(process.env.OneDrive, "Desktop") : "",
      join(homedir(), "OneDrive", "Desktop"),
      join(homedir(), "Desktop"),
    ].filter(Boolean);
    const desktop = candidates.find((folder) => existsSync(folder));
    if (desktop) {
      const path = join(desktop, "CONVITES-PRIVADOS-AMIGO-SECRETO-2026.txt");
      if (existsSync(path) && !resetName) {
        console.log("Arquivo de convites existente preservado; senhas novas exibidas acima.");
      } else if (resetName) {
        console.log("Senha redefinida exibida acima; atualize apenas o convite da pessoa.");
      } else {
        writeFileSync(path, content, { encoding: "utf8", flag: "wx" });
        console.log("Lista privada salva na Área de Trabalho:", path);
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error("FALHA AO PREPARAR CONVITES:", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
