"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight, Check, ChevronDown, CircleCheck, ExternalLink, Eye, EyeOff,
  Gift, Heart, LockKeyhole, LogOut, Plus, RefreshCw, Search, ShieldCheck,
  ShoppingBag, Snowflake, Sparkles, Star, Trash2, TreePine, UserRound,
  WandSparkles, X,
} from "lucide-react";
import s from "./amigo-secreto.module.css";

type Wish = {
  id?: string;
  title: string;
  details: string | null;
  product_url?: string | null;
  url?: string | null;
  sort_order?: number;
};
type State = {
  loggedIn: boolean;
  me?: { name: string; slug: string; revealed: boolean };
  recipient?: { name: string; wishes: Wish[] } | null;
  wishes?: Wish[];
  status?: { total: number; revealed: number };
};

const people = [
  { slug: "marcelo", name: "Marcelo" },
  { slug: "monize", name: "Monize" },
  { slug: "jhonatan", name: "Jhonatan" },
  { slug: "gregory", name: "Gregory" },
  { slug: "julia", name: "Júlia" },
  { slug: "zoe", name: "Zoe" },
  { slug: "zyan", name: "Zyan" },
];
const blankWish = (): Wish => ({ title: "", details: "", url: "" });

async function requestApi(data?: Record<string, unknown>): Promise<any> {
  const response = await fetch("/api/amigo-secreto", {
    method: data ? "POST" : "GET",
    headers: data ? { "Content-Type": "application/json" } : {},
    credentials: "same-origin",
    cache: "no-store",
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const result = await response.json().catch(() => ({ error: "Falha de conexão." }));
  if (!response.ok) throw new Error(result.error || "Não foi possível concluir.");
  return result;
}

function SnowDecoration() {
  return (
    <div className={s.snowDecor} aria-hidden="true">
      <span className={s.snowA}>✳</span>
      <span className={s.snowB}>✦</span>
      <span className={s.snowC}>✳</span>
      <span className={s.snowD}>✧</span>
      <span className={s.snowE}>✳</span>
    </div>
  );
}

function ShopLinks({ wish }: { wish: Wish }) {
  const term = encodeURIComponent(wish.title.trim());
  const raw = wish.product_url || wish.url;
  return (
    <div className={s.shopActions}>
      {raw && (
        <a href={raw} target="_blank" rel="noopener noreferrer nofollow" className={s.shopPrimary}>
          <ExternalLink size={15} /> Link indicado
        </a>
      )}
      <a
        href={`https://lista.mercadolivre.com.br/${term}`}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={s.shopSecondary}
      >
        <Search size={15} /> Mercado Livre
      </a>
      <a
        href={`https://shopee.com.br/search?keyword=${term}`}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={s.shopSecondary}
      >
        <ShoppingBag size={15} /> Shopee
      </a>
    </div>
  );
}

export default function AmigoSecretoPage() {
  const [current, setCurrent] = useState<State | null>(null);
  const [selected, setSelected] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [celebrate, setCelebrate] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");

  const reload = useCallback(async (silent = false) => {
    try {
      if (!silent) setBusy("loading");
      const value: State = await requestApi();
      setCurrent(value);
      if (!silent) setWishes((value.wishes || []).map((w) => ({ ...w, url: w.product_url })));
      if (!value.loggedIn) setEditing(false);
      if (!silent) setError("");
    } catch (e) {
      if (!silent) {
        setCurrent({ loggedIn: false });
        setError(e instanceof Error ? e.message : "Erro inesperado.");
      }
    } finally {
      if (!silent) setBusy("");
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    function visible() {
      if (document.visibilityState === "visible" && !editing && !busy) {
        void reload(true);
      }
    }
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [busy, editing, reload]);

  async function login(event: FormEvent) {
    event.preventDefault();
    setBusy("login"); setError(""); setSuccess("");
    try {
      await requestApi({ action: "login", name: selected, password });
      setPassword("");
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível entrar.");
    } finally { setBusy(""); }
  }

  async function logout() {
    setBusy("logout"); setError("");
    try {
      await requestApi({ action: "logout" });
      setCurrent({ loggedIn: false });
      setEditing(false); setWishes([]); setPassword(""); setCelebrate(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao sair."); }
    finally { setBusy(""); }
  }

  async function draw() {
    setBusy("draw"); setError(""); setCelebrate(false);
    try {
      await requestApi({ action: "draw" });
      await reload(true);
      setCelebrate(true);
      window.setTimeout(() => setCelebrate(false), 4500);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível sortear."); }
    finally { setBusy(""); }
  }

  function editWish(i: number, field: "title" | "details" | "url", value: string) {
    setWishes((before) => before.map((w, index) => index === i ? { ...w, [field]: value } : w));
    setSuccess("");
  }

  async function saveWishes() {
    setBusy("wishes"); setError(""); setSuccess("");
    try {
      const filtered = wishes.filter((w) => (w.title || "").trim() || (w.details || "").trim() || (w.url || "").trim());
      if (filtered.some((w) => !w.title.trim())) {
        throw new Error("Dê um nome a cada presente antes de salvar.");
      }
      await requestApi({ action: "saveWishes", wishes: filtered.map((w) => ({
        title: w.title, details: w.details || "", url: w.url || "",
      })) });
      setEditing(false);
      await reload();
      setSuccess("Sua lista foi salva! Quem tirar você poderá consultá-la.");
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível salvar."); }
    finally { setBusy(""); }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setBusy("password"); setError(""); setSuccess("");
    try {
      await requestApi({ action: "changePassword", currentPassword: oldPin, newPassword: newPin });
      setOldPin(""); setNewPin(""); setChangeOpen(false);
      setSuccess("Senha atualizada com sucesso.");
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao trocar senha."); }
    finally { setBusy(""); }
  }

  const logged = !!current?.loggedIn;
  const revealed = !!current?.recipient;
  const total = current?.status?.total || 7;
  const count = current?.status?.revealed || 0;

  return (
    <main className={s.page}>
      <SnowDecoration />
      <div className={s.topLine} />
      <div className={s.container}>
        <header className={s.header}>
          <div className={s.brand}>
            <div className={s.brandIcon}><Gift size={24} strokeWidth={1.8} /></div>
            <div>
              <span className={s.brandName}>Natal em Família</span>
              <span className={s.brandSub}>AMIGO SECRETO • 2026</span>
            </div>
          </div>
          {logged ? (
            <div className={s.headerActions}>
              <span className={s.loggedAs}><UserRound size={14} /> {current?.me?.name}</span>
              <button className={s.iconButton} type="button" aria-label="Sair" title="Sair" onClick={logout}><LogOut size={19} /></button>
            </div>
          ) : (
            <span className={s.topPill}><Snowflake size={14} /> Edição de Natal</span>
          )}
        </header>

        <section className={s.hero}>
          <div className={s.heroHalo} aria-hidden="true" />
          <div className={s.heroCopy}>
            <div className={s.eyebrow}><Star size={14} fill="currentColor" /> UMA TRADIÇÃO ESPECIAL <Star size={14} fill="currentColor" /></div>
            <h1>O Natal fica mais mágico <em>quando a gente compartilha.</em></h1>
            <p>Sete pessoas, muitos sorrisos e uma surpresa guardada só para você. Que comece a magia do nosso amigo secreto!</p>
            <div className={s.heroMeta}>
              <span><TreePine size={17} /> Natal 2026</span>
              <span><Heart size={16} /> 7 participantes</span>
              <span><Gift size={16} /> Acima de R$ 50</span>
            </div>
          </div>
          <div className={s.heroArt} aria-hidden="true">
            <div className={s.artTwinkleA}>✦</div>
            <div className={s.artTwinkleB}>✧</div>
            <div className={s.artBauble} />
            <div className={s.artGift}>
              <div className={s.artGiftLid} />
              <div className={s.artGiftRibbonV} />
              <div className={s.artGiftRibbonH} />
              <div className={s.artBowLeft} />
              <div className={s.artBowRight} />
              <div className={s.artBowDot} />
            </div>
            <span className={s.artCaption}>surpresas que aquecem o coração</span>
          </div>
        </section>

        {error && <div role="alert" className={s.errorBox}><X size={17} /> {error}<button type="button" onClick={() => setError("")} aria-label="Fechar aviso"><X size={16} /></button></div>}
        {success && <div role="status" className={s.successBox}><CircleCheck size={18} /> {success}</div>}

        {current === null ? (
          <div className={s.loading}><RefreshCw size={23} className={s.spin} /> Carregando a magia do Natal...</div>
        ) : !logged ? (
          <div className={s.loginGrid}>
            <section className={s.loginCard}>
              <div className={s.cardTopIcon}><LockKeyhole size={22} /></div>
              <span className={s.sectionLabel}>ACESSO EXCLUSIVO</span>
              <h2>Seu lugar na nossa festa <span>🎄</span></h2>
              <p className={s.cardIntro}>Escolha seu nome e use a senha que recebeu. Seu segredo estará protegido.</p>
              <form onSubmit={login} className={s.loginForm}>
                <label htmlFor="participant">Quem é você?</label>
                <div className={s.selectWrap}>
                  <select id="participant" value={selected} onChange={(e) => setSelected(e.target.value)} required>
                    <option value="" disabled>Escolha seu nome</option>
                    {people.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
                  </select>
                  <ChevronDown size={17} aria-hidden="true" />
                </div>
                <label htmlFor="password">Sua senha de acesso</label>
                <div className={s.passwordWrap}>
                  <input id="password" type={showPass ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha" autoComplete="current-password" minLength={6} maxLength={100} required />
                  <button type="button" aria-label={showPass ? "Ocultar senha" : "Mostrar senha"} onClick={() => setShowPass(!showPass)}>
                    {showPass ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>
                <button type="submit" className={s.primaryButton} disabled={!!busy || !password || !selected}>
                  {busy === "login" ? "Entrando..." : "Entrar na festa"} <ArrowRight size={19} />
                </button>
              </form>
              <p className={s.loginHint}><ShieldCheck size={15} /> Cada participante tem acesso somente ao seu próprio sorteio.</p>
            </section>

            <aside className={s.sideCard}>
              <div className={s.sideIcon}><Sparkles size={23} /></div>
              <h3>Como funciona essa magia?</h3>
              <div className={s.steps}>
                <div><strong>01</strong><span><b>Entre com sua senha</b><small>Cada pessoa tem seu acesso exclusivo.</small></span></div>
                <div><strong>02</strong><span><b>Revele seu amigo</b><small>O nome será guardado até o Natal.</small></span></div>
                <div><strong>03</strong><span><b>Escolha com carinho</b><small>Consulte a lista de desejos e surpreenda!</small></span></div>
              </div>
              <div className={s.sideNote}><Gift size={18} /><span><b>Nosso combinado:</b> presente acima de R$ 50, com muito carinho!</span></div>
            </aside>
          </div>
        ) : (
          <>
            <div className={s.welcomeBar}>
              <div><span className={s.sectionLabel}>BEM-VINDO(A) À FESTA</span><h2>Olá, {current?.me?.name}! <span>✨</span></h2><p>A magia do seu Natal começa aqui.</p></div>
              <div className={s.progressBox}>
                <span>{count} de {total} já descobriram seu amigo</span>
                <div className={s.progressBar}><span style={{ width: `${total ? Math.round((count / total) * 100) : 0}%` }} /></div>
                <small>O segredo de cada pessoa é individual.</small>
              </div>
            </div>

            <div className={s.appGrid}>
              <section className={`${s.drawCard} ${celebrate ? s.celebrate : ""}`}>
                <div className={s.goldDots} aria-hidden="true">✦ ✧ ✦</div>
                {!revealed ? (
                  <>
                    <div className={s.drawPresent}><Gift size={64} strokeWidth={1.35} /></div>
                    <span className={s.sectionLabel}>UMA SURPRESA ESPECIAL</span>
                    <h2>Pronto para descobrir <em>quem você tirou?</em></h2>
                    <p>Respire fundo, clique no presente e descubra seu amigo secreto. Seu resultado ficará salvo para sempre nesta edição.</p>
                    <button className={s.drawButton} onClick={draw} disabled={!!busy} type="button">
                      <WandSparkles size={20} /> {busy === "draw" ? "Preparando a surpresa..." : "Sortear meu amigo secreto"} <ArrowRight size={19} />
                    </button>
                    <small><LockKeyhole size={14} /> Você não poderá sortear novamente.</small>
                  </>
                ) : (
                  <>
                    {celebrate && <div className={s.confetti} aria-hidden="true">✨ 🎉 ✨ 🎊 ✨</div>}
                    <div className={s.drawPresent}><Gift size={61} strokeWidth={1.35} /></div>
                    <span className={s.sectionLabel}>SEGREDO REVELADO!</span>
                    <h2>Seu amigo secreto é...</h2>
                    <div className={s.recipientName}>{current?.recipient?.name}! <span>🎁</span></div>
                    <p>Que presente especial você vai escolher? Veja as sugestões da pessoa abaixo e prepare uma surpresa inesquecível.</p>
                    <div className={s.drawSaved}><CircleCheck size={17} /> Sorteio salvo com segurança</div>
                  </>
                )}
              </section>

              <section className={s.wishCard}>
                <div className={s.sectionHeading}>
                  <div className={s.headingIcon}><Heart size={22} /></div>
                  <div><span className={s.sectionLabel}>MINHA LISTA DE DESEJOS</span><h2>O que eu gostaria de ganhar</h2></div>
                </div>
                <p className={s.cardIntro}>Conte seus desejos! A pessoa que tirar você poderá ver as ideias e os links que indicar.</p>
                {!editing ? (
                  <>
                    <div className={s.myWishes}>
                      {!wishes.length ? (
                        <div className={s.emptyState}><Gift size={31} /><span>Você ainda não adicionou presentes.</span><small>Cadastre até 10 sugestões para facilitar a escolha.</small></div>
                      ) : wishes.map((w, i) => (
                        <div key={i} className={s.myWishItem}>
                          <span className={s.myWishNum}>{i + 1}</span>
                          <div><b>{w.title}</b>{w.details && <small>{w.details}</small>}{(w.url || w.product_url) && <span className={s.hasLink}><ExternalLink size={12} /> Link incluído</span>}</div>
                        </div>
                      ))}
                    </div>
                    <button type="button" className={s.outlineButton} onClick={() => { setEditing(true); setSuccess(""); }}>
                      <Plus size={18} /> {wishes.length ? "Editar minha lista" : "Criar minha lista de desejos"}
                    </button>
                  </>
                ) : (
                  <div className={s.wishEditor}>
                    {wishes.map((w, i) => (
                      <div className={s.wishForm} key={i}>
                        <div className={s.wishFormTitle}><b>Presente {i + 1}</b><button type="button" aria-label="Excluir presente" onClick={() => setWishes((prev) => prev.filter((_, index) => index !== i))}><Trash2 size={17} /></button></div>
                        <input aria-label={`Nome do presente ${i + 1}`} placeholder="Ex.: Luva de boxe 14 oz" value={w.title} maxLength={120} onChange={(e) => editWish(i, "title", e.target.value)} />
                        <textarea aria-label={`Descrição do presente ${i + 1}`} placeholder="Marca, cor, tamanho, detalhes..." value={w.details || ""} maxLength={300} rows={2} onChange={(e) => editWish(i, "details", e.target.value)} />
                        <input aria-label={`Link do presente ${i + 1}`} type="url" placeholder="https://... (opcional)" value={w.url || ""} maxLength={750} onChange={(e) => editWish(i, "url", e.target.value)} />
                      </div>
                    ))}
                    {wishes.length < 10 &&
                      <button type="button" className={s.addWishButton} onClick={() => setWishes((prev) => [...prev, blankWish()])}><Plus size={16} /> Adicionar presente ({wishes.length}/10)</button>
                    }
                    <div className={s.editorActions}>
                      <button type="button" className={s.saveButton} disabled={!!busy} onClick={saveWishes}><Check size={18} /> {busy === "wishes" ? "Salvando..." : "Salvar meus desejos"}</button>
                      <button type="button" className={s.cancelButton} onClick={() => { setEditing(false); setWishes((current?.wishes || []).map((w) => ({ ...w, url: w.product_url }))); }}>Cancelar</button>
                    </div>
                  </div>
                )}
                <div className={s.wishFoot}><CircleCheck size={16} /> Você pode atualizar seus desejos a qualquer momento.</div>
              </section>
            </div>

            {revealed && (
              <section className={s.receiverCard}>
                <div className={s.receiverHeader}>
                  <div className={s.headingIcon}><ShoppingBag size={22} /></div>
                  <div><span className={s.sectionLabel}>DICAS PARA PRESENTEAR</span><h2>Lista de desejos de {current?.recipient?.name}</h2><p>Escolha algo especial! Confira preços, prazos e frete antes da compra.</p></div>
                  <button type="button" className={s.iconButton} title="Atualizar lista" aria-label="Atualizar lista" onClick={() => reload(true)}><RefreshCw size={18} /></button>
                </div>
                {!current?.recipient?.wishes?.length ? (
                  <div className={s.receiverEmpty}><Gift size={30} /><b>{current?.recipient?.name} ainda não cadastrou seus desejos.</b><span>Volte depois e clique no ícone de atualizar. Você pode escolher outra surpresa enquanto isso.</span></div>
                ) : (
                  <div className={s.receiverList}>
                    {current.recipient.wishes.map((w, i) => (
                      <article className={s.receiverItem} key={w.id || i}>
                        <div className={s.receiverItemTop}><div className={s.numberTile}>{String(i + 1).padStart(2, "0")}</div><div><h3>{w.title}</h3>{w.details && <p>{w.details}</p>}</div></div>
                        <ShopLinks wish={w} />
                      </article>
                    ))}
                  </div>
                )}
                <div className={s.shippingInfo}><Search size={16} /><span>Os botões abrem buscas nas lojas. O menor preço e o frete grátis devem ser conferidos no anúncio com o seu CEP.</span></div>
              </section>
            )}

            <section className={s.settingsLine}>
              <div><LockKeyhole size={17} /> Sua conta é individual. Mantenha seu sorteio em segredo até o Natal!</div>
              <button type="button" onClick={() => { setChangeOpen(!changeOpen); setError(""); }}><LockKeyhole size={15} /> {changeOpen ? "Fechar" : "Trocar minha senha"}</button>
            </section>
            {changeOpen && (
              <form className={s.changeCard} onSubmit={changePassword}>
                <h3>Alterar minha senha</h3>
                <input type="password" placeholder="Senha atual" value={oldPin} onChange={(e) => setOldPin(e.target.value)} required />
                <input type="password" placeholder="Nova senha (mínimo 6 caracteres)" value={newPin} minLength={6} maxLength={80} onChange={(e) => setNewPin(e.target.value)} required />
                <button type="submit" className={s.saveButton} disabled={!!busy}>Salvar nova senha</button>
              </form>
            )}
          </>
        )}

        <footer className={s.footer}>
          <div className={s.footerMark}><TreePine size={18} /> <span>Feito com carinho para a nossa família</span> <Heart size={14} fill="currentColor" /></div>
          <span>Natal 2026 · O melhor presente é estarmos juntos</span>
        </footer>
      </div>
    </main>
  );
}
