"use client";
import { useSyncExternalStore } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { LegalPage } from "@/components/legal/LegalPage";
import { TERMS, TERMS_NOTICE, parseTerms, splitLinks, termsNoticeVisible, type TermsBlock } from "@/lib/legal-terms";

const noChanges = () => () => undefined;
const isUpcoming = () => termsNoticeVisible(TERMS_NOTICE, new Date());

// Términos del servicio (web y apps). Como el resto de páginas legales: castellano solo con
// «es»; cualquier otro idioma ve la versión inglesa.
export default function TermsPage() {
  const { lang } = useLanguage();
  // La fecha de hoy se mira solo en el navegador: el servidor pinta la página una vez para todos los días.
  const upcoming = useSyncExternalStore(noChanges, isUpcoming, () => false);
  const doc = parseTerms(TERMS[lang === "es" ? "es" : "en"]);
  const title = lang === "es" ? "Términos del servicio" : "Terms of Service";
  return (
    <LegalPage title={title} updated={doc.effective}>
      {upcoming && (
        <p className="mt-3 rounded border border-amber-900/50 bg-amber-950/40 px-3 py-2 text-amber-100">
          {lang === "es"
            ? "Esta versión todavía no rige: empieza en la fecha de arriba. Hasta entonces vale la del 16/12/2026, que solo es distinta en lo que dice de los pagos y las propinas. Si la quieres, pídela en avalon@crintech.pro."
            : "This version does not apply yet: it starts on the date above. Until then, the version of 2026-12-16 applies; it only differs in what it says about payments and tips. If you want it, ask for it at avalon@crintech.pro."}
        </p>
      )}
      <Blocks blocks={doc.intro} />
      {doc.sections.map((s) => (
        <section key={s.n}>
          <h2>
            {s.n}. {s.title}
          </h2>
          <Blocks blocks={s.blocks} />
        </section>
      ))}
    </LegalPage>
  );
}

function Blocks({ blocks }: { blocks: TermsBlock[] }) {
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === "p" ? (
          <p key={i} className="mt-3">
            <Linked text={b.text} />
          </p>
        ) : (
          <ul key={i} className="mt-3">
            {b.items.map((it, j) => (
              <li key={j}>
                <Linked text={it.text} />
                {it.sub && (
                  <ul className="mt-1">
                    {it.sub.map((x, k) => (
                      <li key={k}>
                        <Linked text={x} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        ),
      )}
    </>
  );
}

function Linked({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((p, i) =>
        typeof p === "string" ? (
          p
        ) : (
          <a key={i} href={p.href} rel={p.href.startsWith("http") ? "noopener noreferrer" : undefined}>
            {p.label}
          </a>
        ),
      )}
    </>
  );
}
