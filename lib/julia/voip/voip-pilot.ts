// Piloto: regras independentes do discador Vapi e do discador manual.
const DDDS = new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
export function pilotPhone(value: string): string | null {
  const raw = value.trim();
  if (!/^\+?[\d ()-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+') && !/^55\d{10,11}$/.test(digits)) return null;
  if (/^55\d{10,11}$/.test(digits)) digits = digits.slice(2);
  return DDDS.has(digits.slice(0, 2)) && /^\d{2}(?:[2-5]\d{7}|9\d{8})$/.test(digits) ? digits : null;
}
export function nvoipHost(host: string): boolean {
  return /^(?:[a-z0-9-]+\.)*nvoip\.com\.br$/i.test(host);
}
export function pilotConfig(wss: string, domain: string, format: string) {
  try {
    const url = new URL(wss.trim());
    if (url.protocol !== 'wss:' || !nvoipHost(url.hostname) || url.username || url.password || url.search || url.hash) return null;
    if (!nvoipHost(domain) || !['national', 'e164', 'international'].includes(format)) return null;
    return { wss: url.href, domain, format };
  } catch { return null; }
}
export function pilotRamal(value: string) {
  return /^\d{5,20}$/.test(value);
}
export function pilotTarget(phone: string, domain: string, format: string) {
  const normalized = pilotPhone(phone);
  if (!normalized || !nvoipHost(domain)) throw Error('Destino inválido.');
  if (!['national', 'e164', 'international'].includes(format)) throw Error('Formato inválido.');
  const user = format === 'national' ? normalized : (format === 'e164' ? '+55' : '55') + normalized;
  return `sip:${user}@${domain}`;
}
export function technicalOutcome(answered: boolean, cause: string, code?: number) {
  if (answered) return 'Atendida — resultado comercial a conferir';
  if (code === 486 || code === 600 || /\bbusy\b/i.test(cause)) return 'Ocupado';
  if (code === 480) return 'Destino temporariamente indisponível (480)';
  if (code === 404 || code === 484 || code === 604) return 'Destino não localizado ou incompleto';
  if (/no answer|no user responding/i.test(cause)) return 'Não atendeu';
  if (code === 401 || code === 403 || code === 407 || /authentication/i.test(cause)) return 'Autenticação ou autorização rejeitada';
  if (/cancel/i.test(cause)) return 'Cancelada';
  return 'Não completada — verificar causa técnica';
}
