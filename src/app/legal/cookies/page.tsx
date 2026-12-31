"use client";
import { useLanguage } from "@/contexts/LanguageContext";
import { LegalPage } from "@/components/legal/LegalPage";

export default function CookiesPage() {
  const { lang } = useLanguage();
  // EN como fallback universal — ver comentario en aviso-legal/page.tsx.
  if (lang === "es") return <Spanish />;
  return <English />;
}

function Spanish() {
  return (
    <LegalPage title="Política de Cookies" updated="Actualizado: 31/12/2026">
      <h2>🍪 Qué son las cookies</h2>
      <p>
        Una cookie es un pequeño archivo de texto que un sitio web guarda en tu navegador. Las hay
        técnicas (imprescindibles para que el sitio funcione) y las hay de terceros (publicidad,
        analytics, tracking entre sitios).
      </p>

      <h2>📋 Qué cookies usa Avalon Tracker</h2>
      <p>
        <strong>Solo cookies técnicas, esenciales</strong>. Sin analytics. Sin tracking de
        publicidad. Sin cookies de terceros.
      </p>
      <ul>
        <li>
          <code>__Secure-authjs.session-token</code> — cookie de sesión emitida por{" "}
          <a href="https://authjs.dev" target="_blank" rel="noopener noreferrer">
            NextAuth
          </a>
          . Contiene un JWT cifrado con tu identidad para mantenerte logueado. Flags{" "}
          <code>HttpOnly</code>, <code>Secure</code>, <code>SameSite=Lax</code>. Caduca en 14 días
          sin actividad, se renueva cada 24 h si entras. También la usa la cuenta de invitado del
          mapa sin cuenta.
        </li>
        <li>
          <code>__Host-authjs.csrf-token</code> y <code>__Secure-authjs.callback-url</code> — las pone
          el sistema de acceso (NextAuth) al abrir la web, aunque no entres. La primera protege el inicio de sesión de
          peticiones falsas y la segunda guarda a qué página volver. Se borran al cerrar el navegador.
        </li>
        <li>
          <code>__Secure-authjs.pkce.code_verifier</code> — se pone al entrar con Discord y comprueba que
          la vuelta es tuya. Caduca a los 15 minutos.
        </li>
        <li>
          <code>avalon_guest_claim</code> — solo si eres invitado y pulsas «Guardar mis mapas con
          Discord»: lleva firmado el identificador de tu cuenta de invitado para pasar tus mapas a tu
          cuenta de Discord. <code>HttpOnly</code>, <code>SameSite=Lax</code>, caduca a los 20
          minutos y se borra al completar el login.
        </li>
      </ul>
      <p>
        Estas cookies son <strong>necesarias</strong>: sin ellas no puedes entrar. No requieren
        consentimiento explícito bajo el artículo 22.2 de la LSSI-CE (cookies técnicas necesarias
        para la prestación del servicio solicitado por el usuario).
      </p>

      <h2>🚫 Lo que NO hacemos</h2>
      <ul>
        <li>No usamos Google Analytics, Meta Pixel ni ningún tracker de comportamiento.</li>
        <li>No compartimos datos con anunciantes.</li>
        <li>No hay cookies de terceros (solo hay cookies del propio dominio).</li>
        <li>No hay fingerprinting del navegador.</li>
      </ul>

      <h2>⚙️ Cómo gestionar cookies</h2>
      <p>Tienes control total:</p>
      <ul>
        <li>
          <strong>Cerrar sesión</strong> elimina la cookie desde el servidor.
        </li>
        <li>
          <strong>Borrar cookies del navegador</strong> — en cualquier momento desde la configuración
          de tu navegador, equivale a cerrar sesión. Si usas un mapa como invitado, perderás el acceso a él:
          entra antes con Discord para conservarlo.
        </li>
        <li>
          <strong>Bloquear cookies de primera parte</strong> — posible en tu navegador, pero entonces
          no podrás entrar con Discord ni usar un mapa como invitado, porque los dos van con la cookie
          de sesión. Las páginas públicas (zonas, salidas y precios) siguen funcionando.
        </li>
      </ul>

      <h2>💾 localStorage</h2>
      <p>
        Además de las cookies, la web guarda cinco cosas en el <code>localStorage</code> de tu
        navegador. No son cookies: el navegador no las manda solas al servidor, y se quedan en tu
        dispositivo hasta que borres los datos del sitio.
      </p>
      <ul>
        <li>
          <code>avalon-lang</code>: el idioma que eliges.
        </li>
        <li>
          <code>at.server</code>: el servidor del juego que eliges para ver los precios de mercado.
        </li>
        <li>
          <code>avalon-tracker:layout:v2:…</code>: dónde quedan las zonas en el mapa de cada clan que
          abres, para que no se recoloquen cada vez.
        </li>
        <li>
          <code>terms-notice-…</code>: que ya has cerrado el aviso de cambios en los Términos.
        </li>
        <li>
          <code>privacy-notice-…</code>: que ya has cerrado el aviso de cambios en la Política de privacidad.
        </li>
      </ul>

      <h2>🔄 Cambios</h2>
      <p>
        Si en el futuro añadimos más cookies, actualizaremos esta política y notificaremos con un
        banner consentido donde aplique.
      </p>

      <h2>📬 Contacto</h2>
      <p>
        <a href="mailto:avalon@crintech.pro">avalon@crintech.pro</a>
      </p>
    </LegalPage>
  );
}

function English() {
  return (
    <LegalPage title="Cookie Policy" updated="Last updated: 2026-12-31">
      <h2>🍪 What cookies are</h2>
      <p>
        A cookie is a small text file a website stores in your browser. Some are technical
        (essential for the site to work), others are third-party (advertising, analytics,
        cross-site tracking).
      </p>

      <h2>📋 What cookies Avalon Tracker uses</h2>
      <p>
        <strong>Only technical, essential cookies</strong>. No analytics. No ad tracking. No
        third-party cookies.
      </p>
      <ul>
        <li>
          <code>__Secure-authjs.session-token</code> — session cookie issued by{" "}
          <a href="https://authjs.dev" target="_blank" rel="noopener noreferrer">
            NextAuth
          </a>
          . Contains an encrypted JWT with your identity to keep you logged in. Flags{" "}
          <code>HttpOnly</code>, <code>Secure</code>, <code>SameSite=Lax</code>. Expires after 14
          days of inactivity, refreshed every 24 h on active use. The guest account of the free map
          uses it too.
        </li>
        <li>
          <code>avalon_guest_claim</code> — only if you are a guest and press «Keep my maps with
          Discord»: it carries your signed guest account id so your maps move to your Discord
          account. <code>HttpOnly</code>, <code>SameSite=Lax</code>, expires after 20 minutes and is
          deleted when the sign-in completes.
        </li>
        <li>
          <code>__Host-authjs.csrf-token</code> and <code>__Secure-authjs.callback-url</code> — set by the
          sign-in system (NextAuth) when you open the website, even if you do not sign in. The first protects the sign-in from
          forged requests and the second remembers which page to return to. They are deleted when you close the browser.
        </li>
        <li>
          <code>__Secure-authjs.pkce.code_verifier</code> — set when you sign in with Discord; it checks that
          the response is meant for you. Expires after 15 minutes.
        </li>
      </ul>
      <p>
        These cookies are <strong>strictly necessary</strong>: without them you cannot sign in. They
        do not require explicit consent under Spanish LSSI-CE article 22.2 (technical cookies
        necessary for the service requested by the user).
      </p>

      <h2>🚫 What we DO NOT do</h2>
      <ul>
        <li>No Google Analytics, no Meta Pixel, no behavioral trackers.</li>
        <li>We never share data with advertisers.</li>
        <li>No third-party cookies (only first-party from our own domain).</li>
        <li>No browser fingerprinting.</li>
      </ul>

      <h2>⚙️ How to manage cookies</h2>
      <p>You have full control:</p>
      <ul>
        <li>
          <strong>Sign out</strong> removes the cookie server-side.
        </li>
        <li>
          <strong>Clear browser cookies</strong> — from your browser settings at any time, equivalent
          to signing out. If you use a map as a guest, you will lose access to it: sign in with Discord first to keep it.
        </li>
        <li>
          <strong>Block first-party cookies</strong> — possible in your browser, but then you
          can&apos;t sign in with Discord or use a map as a guest, because both rely on the session
          cookie. The public pages (zones, exits and prices) keep working.
        </li>
      </ul>

      <h2>💾 localStorage</h2>
      <p>
        Besides cookies, the site stores five things in your browser&apos;s{" "}
        <code>localStorage</code>. They are not cookies: your browser does not send them to the server
        on its own, and they stay on your device until you clear the site&apos;s data.
      </p>
      <ul>
        <li>
          <code>avalon-lang</code>: the language you choose.
        </li>
        <li>
          <code>at.server</code>: the game server you choose for market prices.
        </li>
        <li>
          <code>avalon-tracker:layout:v2:…</code>: where the zones sit on the map of each clan you
          open, so they don&apos;t rearrange every time.
        </li>
        <li>
          <code>terms-notice-…</code>: that you have already closed the notice about changes to the Terms.
        </li>
        <li>
          <code>privacy-notice-…</code>: that you have already closed the notice about changes to the Privacy Policy.
        </li>
      </ul>

      <h2>🔄 Changes</h2>
      <p>
        If we add more cookies in the future, we will update this policy and, where applicable,
        surface a consent banner.
      </p>

      <h2>📬 Contact</h2>
      <p>
        <a href="mailto:avalon@crintech.pro">avalon@crintech.pro</a>
      </p>
    </LegalPage>
  );
}
