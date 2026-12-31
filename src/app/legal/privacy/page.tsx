"use client";
import { useEffect } from "react";
import Link from "next/link";
import { useLanguage } from "@/contexts/LanguageContext";
import { LegalPage } from "@/components/legal/LegalPage";

const UPDATED_ISO = "2026-12-31";

export default function PrivacyPolicyPage() {
  const { lang } = useLanguage();
  // El servidor pinta la versión inglesa; si el idioma cambia al hidratar,
  // el navegador ya ha hecho el salto a #borrar-cuenta (enlace de Play) y
  // se pierde. Se repite con el idioma ya pintado.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, [lang]);
  // EN como fallback universal — ver comentario en aviso-legal/page.tsx.
  if (lang === "es") return <Spanish />;
  return <English />;
}

function Spanish() {
  return (
    <LegalPage title="Política de Privacidad" updated="Actualizado: 31/12/2026">
      <h2>👤 Responsable del tratamiento</h2>
      <p>
        El responsable del tratamiento es <strong>Cristobal Ruiz Lorite</strong>, trabajador
        autónomo, que opera Avalon Tracker con el nombre comercial <strong>Crintech Studios</strong>.
        Para consultas sobre privacidad o datos personales, o para ejercer tus derechos, escribe a{" "}
        <a href="mailto:privacidad@crintech.pro">privacidad@crintech.pro</a>. El resto de sus datos de
        identificación están en el <Link href="/legal/aviso-legal">Aviso legal</Link>, y las
        condiciones de uso, en los <Link href="/legal/terms">Términos del servicio</Link>.
      </p>

      <h2>📦 Qué datos recogemos</h2>
      <p>Cuando te registras con Discord OAuth, guardamos lo mínimo necesario para que funcione:</p>
      <ul>
        <li>
          <strong>Identificador Discord</strong> (ID numérico, username, global nickname, avatar).
        </li>
        <li>
          <strong>Email</strong> asociado a tu cuenta Discord (autorizado vía el scope{" "}
          <code>email</code> de OAuth). Lo usamos solo para escribirte sobre tu cuenta, por ejemplo si pides su borrado.
        </li>
        <li>
          <strong>Nombre visible</strong>, si eliges uno en tu perfil.
        </li>
        <li>
          <strong>Clanes</strong> en los que participas dentro de Avalon Tracker, y tu rol en cada uno.
        </li>
        <li>
          <strong>Rutas</strong> que creas o contribuyes en esos clanes (zonas Roads of Avalon,
          portales, timers), y las notas, los partes de seguridad y el webhook de Discord que se pongan en un mapa.
        </li>
        <li>
          <strong>Historial de acciones</strong> de cada mapa: quién creó, cambió, borró, restauró o
          compartió algo y cuándo, también desde la app. Lo ven los administradores del mapa.
        </li>
      </ul>
      <p>
        <strong>Mapa sin cuenta (invitado)</strong>: si creas un mapa gratis sin entrar con Discord,
        abrimos una cuenta de invitado con un identificador propio, sin pedirte nombre ni correo. Se
        reconoce por la cookie de sesión de tu navegador o, en la app, por la credencial del móvil. Guarda los mapas y rutas que crees en
        ella, y la fecha de su último uso. Si luego entras con Discord, esos mapas pasan a tu cuenta y la de invitado se borra.
      </p>
      <p>
        <strong>App móvil (iOS / Android)</strong>: funciona sin cuenta y guarda tus rutas en el
        dispositivo. Si decides vincularla a tu cuenta (con el QR de la web, con Discord o como
        invitado), la app envía a Avalon Tracker las rutas, portales y notas de tus mapas, con sus horas y estados.
        De cada móvil vinculado guardamos un identificador, su nombre o modelo, la huella de su
        credencial (que solo sirve para la API de la app) y las fechas de alta, último uso y
        revocación, para que puedas reconocerlo y revocarlo desde tu perfil. Puedes desvincular el
        móvil cuando quieras (con la versión 2.0.0, para que deje de figurar en tu cuenta, revócalo también desde tu perfil): las rutas se quedan en él y, si lo vuelves a vincular, pueden subirse a
        la cuenta que elijas. Si configuras un webhook de Discord, las rutas que decidas enviar van a ese canal de Discord. Los enlaces y códigos QR de una ruta llevan la ruta y sus notas dentro
        del propio enlace. Los enlaces de un mapa dan acceso a lo que hay en el servidor, para ver o
        para editar, y puedes revocarlos; lo que otra persona ya se haya descargado puede quedarse en
        su móvil. En Android, hasta la versión 2.0.0, el lector de códigos QR usa ML Kit, de Google: la imagen de la cámara se
        procesa en tu móvil y no se envía, pero ML Kit manda a Google datos técnicos (modelo del móvil, versiones de Android y de la
        app, un identificador de la instalación, rendimiento y errores), que Google usa para diagnóstico y estadísticas.
        Las fichas de zona piden los precios públicos de mercado (Albion Online Data Project)
        a avalontracker.app: se envían la zona, el servidor del juego y el encantamiento, sin tu
        cuenta.
      </p>
      <p>
        <strong>Qué ve quien tiene un enlace de tu mapa</strong>: sin cuenta, el nombre del mapa, sus rutas y sus notas. Los
        mapas creados con Discord hasta el 31/12/2026 llevan de serie el nombre de quien los creó; puedes cambiarlo en los
        ajustes del mapa, en la web. No ve quién hizo cada ruta. Si además se une al mapa, ve quién participa, pero solo con el nombre visible que cada
        uno eligió, no su cuenta de Discord. El dueño del mapa sí ve el usuario, el nombre y el avatar de Discord de quien se
        une. En los clanes de Discord, los miembros se ven entre sí con su usuario, su nombre y su avatar.
      </p>
      <p>
        <strong>Formulario de sugerencias</strong>: si nos escribes desde la página de{" "}
        <Link href="/feedback">sugerencias</Link>, recogemos tu mensaje y, si los pones, tu correo y
        tu usuario de Discord (los dos son opcionales). También van el idioma, la versión de la web y el
        navegador que usas. Los enviamos a Vigil Bot, nuestro servicio de
        soporte, que abre un tique en nuestro servidor de Discord para atenderte.
      </p>
      <p>
        <strong>No recogemos</strong> datos de pago ni accedemos a tu partida de Albion Online: solo hay lo
        que tú y las personas con las que compartes un mapa escribís en él. No guardamos tu IP en la
        base de datos: se usa en memoria, como mucho 24 horas, para frenar abusos.
      </p>

      <h2>🎯 Finalidad y base legal</h2>
      <p>Usamos tus datos exclusivamente para prestar el servicio:</p>
      <ul>
        <li>
          <strong>Autenticación</strong> (base legal: ejecución de contrato — hace falta para sincronizar y
          para los mapas compartidos; las rutas guardadas en el móvil y las páginas públicas funcionan
          sin cuenta).
        </li>
        <li>
          <strong>Sincronización de roles</strong> con el servidor Discord de tu clan via Vigil Bot
          (base legal: interés legítimo + consentimiento al conectar tu cuenta Discord).
        </li>
        <li>
          <strong>Auditoría</strong> de acciones en clanes para que los admin vean quién hizo qué,
          también desde la app. Al cambiar una nota de ruta o de salto se apunta el texto nuevo con tu nombre, hasta que
          esa ruta o ese salto se elimina del todo (base legal: interés legítimo — seguridad y trazabilidad).
        </li>
        <li>
          <strong>Sugerencias</strong>: leer lo que nos escribes y contestarte (base legal: interés legítimo en atenderte y mejorar el servicio).
        </li>
        <li>
          <strong>Propinas de Ko-fi</strong>: llevar las cuentas (base legal: obligación legal).
        </li>
        <li>
          <strong>Dirección IP</strong>: frenar abusos (base legal: interés legítimo en la seguridad del servicio).
        </li>
      </ul>
      <p>
        No usamos tus datos para publicidad, perfilado, ni los vendemos a terceros. No hay analytics
        de comportamiento.
      </p>

      <h2>🤝 Cesión a terceros</h2>
      <p>Los datos técnicamente pasan por:</p>
      <ul>
        <li>
          <strong>Discord</strong> — el login OAuth los suministra. Se rigen por la{" "}
          <a href="https://discord.com/privacy" target="_blank" rel="noopener noreferrer">
            política de privacidad de Discord
          </a>
          .
        </li>
        <li>
          <strong>Vigil Bot</strong> — servicio propio de Crintech Studios, comparte claves seguras
          con Avalon Tracker para sincronizar roles. Alojado en la misma infraestructura.
        </li>
        <li>
          <strong>Hetzner Cloud / Coolify</strong> — proveedor de hosting donde corre la aplicación y
          la base de datos.
        </li>
        <li>
          <strong>Cloudflare</strong> — protege y acelera la web. Todas las visitas pasan por su red, así que ve tu IP y los
          datos técnicos de la conexión.
        </li>
        <li>
          <strong>Google Drive</strong> — guarda las copias de seguridad de la base de datos, cifradas
          antes de salir de nuestras máquinas; la clave solo la tenemos nosotros.
        </li>
        <li>
          <strong>Ko-fi</strong> — solo si dejas una propina en la web. El pago se hace en su página, y
          nos enseña lo que pongas allí (nombre, correo y mensaje) y el importe. Lo usamos solo para
          llevar las cuentas y no lo unimos a tu cuenta de Avalon Tracker.
        </li>
      </ul>
      <p>
        <strong>Fuera de la Unión Europea</strong>: Discord, Cloudflare y Google son empresas de Estados Unidos, así que parte de
        tus datos puede tratarse allí. Las tres declaran estar adheridas al Marco de Privacidad de Datos UE-EE. UU., al que la
        Comisión Europea reconoce un nivel de protección adecuado. Ko-fi es una empresa del Reino Unido, país que también tiene
        una decisión de adecuación de la Comisión Europea.
      </p>
      <p>
        <strong>No cedemos datos a anunciantes, brokers, ni terceros ajenos al funcionamiento del
        servicio.</strong>
      </p>

      <h2>⏳ Retención</h2>
      <ul>
        <li>
          <strong>Cuenta de usuario</strong>: mientras exista. Puedes pedir su borrado cuando quieras
          (ver «Borrar tu cuenta»).
        </li>
        <li>
          <strong>Cuenta de invitado</strong>: se borra, con sus mapas y rutas, tras 30 días sin
          actividad (o antes, si entras con Discord y se fusiona con tu cuenta, o si pides su borrado).
        </li>
        <li>
          <strong>Dispositivos vinculados</strong>: al revocar uno deja de tener acceso. Su registro se borra
          con tu cuenta.
        </li>
        <li>
          <strong>Rutas</strong>: hasta que las borres o se borre su mapa. Que caduque una
          ruta no la borra al momento: pasa sola a la papelera la próxima vez que un miembro abre el mapa en la web, y se
          elimina 7 días después. Si nadie lo abre, sigue guardada.
        </li>
        <li>
          <strong>Rutas y saltos que borras</strong>: pasan 7 días en la papelera, donde se pueden
          recuperar, y después se eliminan del todo de la base de datos.
        </li>
        <li>
          <strong>Mensajes del formulario de sugerencias</strong>: a los 30 días de cerrar tu aviso
          borramos tu correo y tu usuario de Discord; en las copias de seguridad pueden seguir más tiempo. Lo que
          escribiste y los datos técnicos (idioma, versión y navegador) los conservamos después, sin esos datos de
          contacto, mientras sirvan para consultar fallos ya tratados. Puedes pedirnos que los borremos en{" "}
          <a href="mailto:avalon@crintech.pro">avalon@crintech.pro</a>.
        </li>
        <li>
          <strong>Historial de acciones</strong>: mientras exista el mapa; al borrarse el mapa se borra
          entero. El texto de una nota sale del historial cuando su ruta o su salto se elimina del todo.
        </li>
        <li>
          <strong>Solicitudes de borrado</strong>: guardamos la fecha de la solicitud y su resultado. El
          identificador interno de la cuenta y las huellas de sus dispositivos se conservan 7 meses
          después de cerrarla, para poder confirmarte el borrado y volver a aplicarlo si hubiera que
          restaurar una copia de seguridad; después solo quedan el estado, la vía por la que llegó, si era de
          un invitado, las fechas y los recuentos.
        </li>
        <li>
          <strong>Copias de seguridad de la base de datos</strong>: como máximo 7 meses.
        </li>
      </ul>

      <h2>⚖️ Tus derechos (GDPR / LOPDGDD)</h2>
      <p>Como usuario tienes derecho a:</p>
      <ul>
        <li>
          <strong>Acceso</strong>: saber qué datos guardamos sobre ti (pide un dump).
        </li>
        <li>
          <strong>Rectificación</strong>: corregir datos inexactos.
        </li>
        <li>
          <strong>Supresión</strong> (&quot;derecho al olvido&quot;): borrar tu cuenta y datos
          asociados (ver <a href="#borrar-cuenta">Borrar tu cuenta</a>).
        </li>
        <li>
          <strong>Portabilidad</strong>: recibir tus datos en formato estructurado (JSON).
        </li>
        <li>
          <strong>Oposición</strong>: oponerte a usos específicos de tus datos.
        </li>
        <li>
          <strong>Limitación</strong>: pedir que dejemos de usar tus datos mientras se resuelve una reclamación.
        </li>
        <li>
          <strong>Retirar consentimiento</strong>: pide el borrado de tu cuenta y quita el permiso de Avalon Tracker en
          Discord (Ajustes de usuario → Aplicaciones autorizadas). Cerrar sesión solo te saca de este navegador: no borra datos.
        </li>
      </ul>
      <p>
        Para ejercer cualquier derecho escribe a{" "}
        <a href="mailto:privacidad@crintech.pro">privacidad@crintech.pro</a>. Respondemos en un plazo máximo
        de 30 días. También puedes reclamar ante la AEPD (
        <a href="https://www.aepd.es" target="_blank" rel="noopener noreferrer">
          www.aepd.es
        </a>
        ) si consideras que no atendimos correctamente.
      </p>

      <h2 id="borrar-cuenta" className="scroll-mt-36 md:scroll-mt-20">🗑️ Borrar tu cuenta</h2>
      <p>
        Puedes pedir que borremos tu cuenta de Avalon Tracker (web y app móvil) y sus datos, también si
        es una cuenta de invitado:
      </p>
      <ol>
        <li>En la app: Ajustes → Cuenta y sincronización → «Solicitar el borrado de mi cuenta».</li>
        <li>En la web: Perfil → «Solicitar el borrado de mi cuenta».</li>
        <li>
          Por correo, si ya no puedes entrar: escribe a{" "}
          <a href="mailto:avalon@crintech.pro?subject=Borrar%20mi%20cuenta">avalon@crintech.pro</a>{" "}
          desde la dirección de correo de tu cuenta de Discord, con el asunto «Borrar mi cuenta» y tu
          usuario de Discord. Solo atendemos las peticiones que llegan desde el correo de la cuenta. Al
          recibirla, te escribimos a esa misma dirección con la fecha límite y un código, por si no la
          hubieras pedido tú: así nadie puede borrar la cuenta de otra persona. Si fuiste tú y quieres
          que lo hagamos antes, responde con ese código.
        </li>
      </ol>
      <p>
        Pedirlo no borra nada en el momento. Lo hacemos a mano, en <strong>14 días como máximo</strong>{" "}
        desde la solicitud. Hasta entonces la cuenta sigue funcionando, verás un aviso con la fecha
        límite y puedes anular la solicitud desde la app o desde la web. Cuando esté borrada, la app y
        la web te lo confirman al volver a abrirlas; si tu cuenta tiene un correo real, también te
        escribimos.
      </p>
      <p>
        <strong>Qué se borra</strong>: tu cuenta (ID, usuario, avatar y email de Discord, nombre
        visible), los dispositivos vinculados, tu pertenencia a mapas de clan, los enlaces de compartir
        que creaste y tus mapas personales enteros, con todo lo que contienen (también lo que otras
        personas añadieron en ellos). Las rutas que creaste en mapas de otros se borran de esos mapas:
        pasan por la papelera, sin nota y sin tu nombre, para que el borrado llegue a los móviles de los
        demás, y se eliminan del todo a los 7 días. También vaciamos las notas de ruta, las notas de
        salto y los partes de seguridad que escribiste en mapas de otros, cuando el registro del mapa
        permite saber que eran tuyos. Los enlaces para compartir que creaste dejan de funcionar, y quien
        entró a un mapa por uno de ellos deja de tener acceso.
      </p>
      <p>
        <strong>Qué se queda, sin tu nombre</strong>: el registro de acciones de los mapas de clan
        conserva la línea (qué se hizo y cuándo), pero sin tu nombre y sin el detalle. Los saltos que
        añadiste a rutas de otros y los cambios de estado o de tiempo que hiciste en ellas se quedan, sin
        tu nombre. Si creaste un clan de Discord, el clan sigue para sus miembros.
      </p>
      <p>
        <strong>Qué no podemos borrar</strong>:
      </p>
      <ul>
        <li>Las copias que queden en los móviles de otras personas que no sincronicen en los 7 días siguientes al borrado.</li>
        <li>Los mensajes que ya se publicaron en Discord.</li>
        <li>Las notas de ruta y de salto puestas desde la app en rutas de otros antes del 30/12/2026, cuando no quedó apuntado quién las escribió.</li>
        <li>
          Las copias de seguridad de la base de datos, hasta que caducan: las guardamos como máximo 7
          meses y, si hubiera que restaurar una, volvemos a aplicar los borrados ya hechos.
        </li>
        <li>
          Las rutas guardadas solo en tu móvil: no las vemos. Se quedan en él y se borran al desinstalar
          la app, aunque la copia de seguridad del propio móvil puede incluirlas.
        </li>
      </ul>
      <p>
        Si usas la app como <strong>invitado</strong> y solo desvinculas el móvil, la cuenta no se borra
        en el momento: se borra sola, con sus mapas y rutas, a los 30 días de su último uso
        (si otras personas siguen usando un mapa tuyo, a los 30 días de que dejen de hacerlo).
      </p>

      <h2>🍪 Cookies</h2>
      <p>
        Solo usamos cookies técnicas: la de sesión (NextAuth), que te mantiene dentro; dos del sistema de
        acceso, que se ponen al abrir la web, y otras de vida corta al entrar con Discord o al guardar con Discord los
        mapas de invitado. Ver detalle
        en{" "}
        <Link href="/legal/cookies">Política de cookies</Link>.
      </p>

      <h2>🔒 Seguridad</h2>
      <p>
        Transmitimos todo vía HTTPS. Las contraseñas no se almacenan (autenticación delegada a
        Discord OAuth). De las credenciales de los móviles y de los enlaces de mapa solo guardamos su huella. Aplicamos medidas técnicas
        razonables contra accesos no autorizados.
      </p>

      <h2>🧒 Menores</h2>
      <p>
        Avalon Tracker no está dirigido a menores de 14 años. Si crees que un menor de esa edad nos ha dado
        datos, escríbenos a <a href="mailto:privacidad@crintech.pro">privacidad@crintech.pro</a> y los borraremos.
      </p>

      <h2>🔄 Cambios en esta política</h2>
      <p>
        Si cambiamos esta política, publicaremos la nueva versión aquí, con su fecha arriba. Si el cambio es
        importante, lo anunciaremos también con un aviso visible en la web.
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
    <LegalPage title="Privacy Policy" updated="Last updated: 2026-12-31">
      <h2>👤 Data controller</h2>
      <p>
        The data controller is <strong>Cristobal Ruiz Lorite</strong>, a self-employed individual who
        runs Avalon Tracker under the trade name <strong>Crintech Studios</strong>. For privacy or
        personal data questions, or to exercise your rights, contact{" "}
        <a href="mailto:privacidad@crintech.pro">privacidad@crintech.pro</a>. The rest of the
        controller&apos;s identification details are in the{" "}
        <Link href="/legal/aviso-legal">Legal notice</Link>, and the terms of use are in the{" "}
        <Link href="/legal/terms">Terms of service</Link>.
      </p>

      <h2>📦 What we collect</h2>
      <p>When you sign in with Discord OAuth, we store only what we need to run the service:</p>
      <ul>
        <li>
          <strong>Discord identifier</strong> (numeric ID, username, global nickname, avatar).
        </li>
        <li>
          <strong>Email</strong> tied to your Discord account (granted via the OAuth{" "}
          <code>email</code> scope). We only use it to write to you about your account, for example if you ask for its deletion.
        </li>
        <li>
          <strong>Display name</strong>, if you choose one in your profile.
        </li>
        <li>
          <strong>Clans</strong> you belong to within Avalon Tracker, and your role in each.
        </li>
        <li>
          <strong>Routes</strong> you create or contribute to in those clans (Roads of Avalon zones,
          portals, timers), and the notes, safety reports and Discord webhook added to a map.
        </li>
        <li>
          <strong>Action log</strong> of each map: who created, changed, deleted, restored or shared
          something and when, also from the app. The map&apos;s admins can see it.
        </li>
      </ul>
      <p>
        <strong>Map without an account (guest)</strong>: if you create a free map without signing in
        with Discord, we open a guest account with its own identifier, without asking for your name or email. It is
        recognised by your browser&apos;s session cookie or, in the app, by the phone&apos;s credential. It holds the maps and routes you create, and the date it was last used. If you
        later sign in with Discord, those maps move to your account and the guest account is deleted.
      </p>
      <p>
        <strong>Mobile app (iOS / Android)</strong>: works without an account and keeps your routes on
        your device. If you choose to link it to your account (with the QR from the website, with
        Discord or as a guest), the app sends Avalon Tracker the routes, portals and notes of your maps, with their times and
        statuses. For each linked phone we store an identifier, its name or model, the fingerprint of
        its credential (which only works for the app API) and the dates it was linked, last used and
        revoked, so you can recognise and revoke it from your profile. You can unlink the phone at any
        time (with version 2.0.0, to stop it being listed in your account, revoke it from your profile too): your routes stay on it and, if you link it again, they may be uploaded to the account you
        choose. If you set up a Discord
        webhook, the routes you choose to send go to that Discord channel. Links and QR codes for a route carry the route and its notes inside
        the link. Links for a map give access to what is on the server, to view or to edit, and you can
        revoke them; whatever someone else has already downloaded may stay on their phone. On Android, up to version 2.0.0, the QR code reader uses Google&apos;s ML Kit: the camera image is
        processed on your phone and is not sent, but ML Kit sends Google technical data (phone model, Android and app versions,
        an installation identifier, performance and errors), which Google uses for diagnostics and statistics. Zone pages
        fetch public market prices (Albion Online Data Project) from avalontracker.app: the zone, the
        game server and the enchantment are sent, without your account.
      </p>
      <p>
        <strong>What someone with a link to your map can see</strong>: without an account, the map&apos;s name, its routes and its
        notes. Maps created with Discord up to 2026-12-31 carry their creator&apos;s name by default; you can change it in the
        map settings, on the website. They do not see who made each route. If they also join the map, they see who takes part, but only with the display name each
        person chose, not their Discord account. The map&apos;s owner does see the Discord username, name and avatar of anyone who
        joins. In Discord clans, members see each other&apos;s username, name and avatar.
      </p>
      <p>
        <strong>Feedback form</strong>: if you write to us from the{" "}
        <Link href="/feedback">feedback</Link> page, we collect your message and, if you add them,
        your email and your Discord username (both optional). Your language, the website version and the
        browser you use are sent too. We send them to Vigil Bot, our support
        service, which opens a ticket on our Discord server so we can help you.
      </p>
      <p>
        <strong>We do not collect</strong> payment data or access your Albion Online game: there is only
        what you and the people you share a map with write in it. We do not store your IP in the
        database: it is used in memory, for 24 hours at most, to stop abuse.
      </p>

      <h2>🎯 Purpose and legal basis</h2>
      <p>We use your data solely to deliver the service:</p>
      <ul>
        <li>
          <strong>Authentication</strong> (legal basis: performance of contract — needed to sync and for
          shared maps; routes kept on the phone and the public pages work without an account).
        </li>
        <li>
          <strong>Role sync</strong> with your clan&apos;s Discord server via Vigil Bot (legal basis:
          legitimate interest + consent when you connect your Discord account).
        </li>
        <li>
          <strong>Audit</strong> of clan actions so admins can see who did what, also from the app. When
          you change a route or hop note, the new text is recorded with your name, until
          that route or hop is permanently deleted (legal basis:
          legitimate interest — security and traceability).
        </li>
        <li>
          <strong>Feedback</strong>: reading what you write to us and replying (legal basis: legitimate interest in helping you and improving the service).
        </li>
        <li>
          <strong>Ko-fi tips</strong>: keeping our accounts (legal basis: legal obligation).
        </li>
        <li>
          <strong>IP address</strong>: stopping abuse (legal basis: legitimate interest in the security of the service).
        </li>
      </ul>
      <p>
        We do not use your data for advertising, profiling, and we do not sell it to third parties.
        No behavioral analytics.
      </p>

      <h2>🤝 Third parties</h2>
      <p>Data technically passes through:</p>
      <ul>
        <li>
          <strong>Discord</strong> — provides the OAuth login. Governed by the{" "}
          <a href="https://discord.com/privacy" target="_blank" rel="noopener noreferrer">
            Discord privacy policy
          </a>
          .
        </li>
        <li>
          <strong>Vigil Bot</strong> — Crintech Studios own service, exchanges secure keys with
          Avalon Tracker for role sync. Hosted on the same infrastructure.
        </li>
        <li>
          <strong>Hetzner Cloud / Coolify</strong> — hosting provider running the app and database.
        </li>
        <li>
          <strong>Cloudflare</strong> — protects and speeds up the website. Every visit goes through its network, so it sees
          your IP and the technical details of the connection.
        </li>
        <li>
          <strong>Google Drive</strong> — stores the database backups, encrypted before they leave our
          machines; only we hold the key.
        </li>
        <li>
          <strong>Ko-fi</strong> — only if you leave a tip on the web. The payment is made on its page,
          and it shows us what you enter there (name, email and message) and the amount. We use it only
          for our accounts and do not link it to your Avalon Tracker account.
        </li>
      </ul>
      <p>
        <strong>Outside the European Union</strong>: Discord, Cloudflare and Google are United States companies, so some of your
        data may be processed there. All three state that they adhere to the EU-U.S. Data Privacy Framework, which the European
        Commission recognises as providing an adequate level of protection. Ko-fi is a company in the United Kingdom, which
        also has an adequacy decision from the European Commission.
      </p>
      <p>
        <strong>We never share data with advertisers, data brokers, or third parties outside service
        operation.</strong>
      </p>

      <h2>⏳ Retention</h2>
      <ul>
        <li>
          <strong>User account</strong>: while it exists. You can ask for it to be deleted at any time
          (see &quot;Delete your account&quot;).
        </li>
        <li>
          <strong>Guest account</strong>: deleted, with its maps and routes, after 30 days without
          activity (or earlier, if you sign in with Discord and it merges into your account, or if you
          request its deletion).
        </li>
        <li>
          <strong>Linked devices</strong>: once revoked, a device loses access. Its record is deleted with
          your account.
        </li>
        <li>
          <strong>Routes</strong>: until you delete them or their map is deleted. An expired
          route is not deleted right away: it goes to the trash by itself the next time a member opens the map on the website,
          and is removed 7 days later. If nobody opens it, it stays stored.
        </li>
        <li>
          <strong>Routes and hops you delete</strong>: they stay in the trash for 7 days, where they
          can be restored, and are then permanently deleted from the database.
        </li>
        <li>
          <strong>Feedback form messages</strong>: 30 days after we close your ticket we delete your email
          and your Discord username; they may stay in backups for longer. What you wrote and the technical data (language,
          version and browser) are kept after that, without those contact details, for as long as they are useful to look up
          issues already handled. You can ask us to delete them at{" "}
          <a href="mailto:avalon@crintech.pro">avalon@crintech.pro</a>.
        </li>
        <li>
          <strong>Action log</strong>: while the map exists; when a map is deleted, its whole log goes too.
          The text of a note leaves the log when its route or hop is permanently deleted.
        </li>
        <li>
          <strong>Deletion requests</strong>: we keep the date of the request and its outcome. The
          account&apos;s internal identifier and the fingerprints of its devices are kept for 7 months
          after the request is closed, so that we can confirm the deletion to you and apply it again if
          a backup ever had to be restored; after that only the status, how the request reached us, whether it was a guest account, dates and
          counts remain.
        </li>
        <li>
          <strong>Database backups</strong>: 7 months at most.
        </li>
      </ul>

      <h2>⚖️ Your rights (GDPR)</h2>
      <p>As a user you have the right to:</p>
      <ul>
        <li>
          <strong>Access</strong>: know what data we store about you (request a dump).
        </li>
        <li>
          <strong>Rectification</strong>: correct inaccurate data.
        </li>
        <li>
          <strong>Erasure</strong> (&quot;right to be forgotten&quot;): delete your account and
          related data (see <a href="#borrar-cuenta">Delete your account</a>).
        </li>
        <li>
          <strong>Portability</strong>: receive your data in a structured format (JSON).
        </li>
        <li>
          <strong>Object</strong>: oppose specific uses of your data.
        </li>
        <li>
          <strong>Restriction</strong>: ask us to stop using your data while a complaint is being resolved.
        </li>
        <li>
          <strong>Withdraw consent</strong>: request the deletion of your account and remove Avalon Tracker&apos;s permission
          in Discord (User Settings → Authorized Apps). Signing out only signs you out of this browser: it deletes no data.
        </li>
      </ul>
      <p>
        To exercise any right, email <a href="mailto:privacidad@crintech.pro">privacidad@crintech.pro</a>. We
        reply within 30 days. You may also lodge a complaint with the Spanish Data Protection Agency
        (
        <a href="https://www.aepd.es" target="_blank" rel="noopener noreferrer">
          www.aepd.es
        </a>
        ) if you believe we haven&apos;t handled your request properly.
      </p>

      <h2 id="borrar-cuenta" className="scroll-mt-36 md:scroll-mt-20">🗑️ Delete your account</h2>
      <p>
        You can ask us to delete your Avalon Tracker account (web and mobile app) and its data,
        including a guest account:
      </p>
      <ol>
        <li>In the app: Settings → Account &amp; sync → &quot;Request deletion of my account&quot;.</li>
        <li>On the website: Profile → &quot;Request deletion of my account&quot;.</li>
        <li>
          By email, if you can no longer sign in: write to{" "}
          <a href="mailto:avalon@crintech.pro?subject=Delete%20my%20account">avalon@crintech.pro</a>{" "}
          from the email address of your account (the one on your Discord account), with the subject
          &quot;Delete my account&quot; and your Discord username. We only act on requests that come
          from the account&apos;s own email. When we receive one, we write to that same address with
          the deadline and a code, in case it was not you who asked: that way nobody can delete someone
          else&apos;s account. If it was you and you want us to do it sooner, reply with that code.
        </li>
      </ol>
      <p>
        Requesting it deletes nothing right away. We do it by hand, within{" "}
        <strong>14 days at most</strong> of the request. Until then the account keeps working, you will
        see a notice with the deadline, and you can cancel the request from the app or the website.
        Once it is deleted, the app and the website confirm it the next time you open them; if your
        account has a real email address, we also write to you.
      </p>
      <p>
        <strong>What is deleted</strong>: your account (Discord ID, username, avatar and email, display
        name), your linked devices, your clan map memberships, the share links you created and your
        personal maps in full, with everything in them (including what other people added). The routes
        you created in other people&apos;s maps are deleted from those maps: they go through the trash,
        with no note and without your name, so that the deletion reaches everyone else&apos;s phones, and
        are removed for good after 7 days. We also clear the route notes, hop notes and security reports
        you wrote in other people&apos;s maps, when the map&apos;s log lets us know they were yours. The
        share links you created stop working, and anyone who joined a map through one of them loses
        access.
      </p>
      <p>
        <strong>What stays, without your name</strong>: the action log of clan maps keeps the entry
        (what was done and when), but without your name or its details. The hops you added to other
        people&apos;s routes and the status or time changes you made to them stay, without your name. If
        you created a Discord clan, the clan stays for its members.
      </p>
      <p>
        <strong>What we cannot delete</strong>:
      </p>
      <ul>
        <li>Copies left on the phones of other people who do not sync within 7 days of the deletion.</li>
        <li>Messages already posted on Discord.</li>
        <li>Route and hop notes added from the app on other people&apos;s routes before 2026-12-30, when there is no record of who wrote them.</li>
        <li>
          Database backups, until they expire: we keep them for 7 months at most and, if one ever had to
          be restored, we apply the completed deletions again.
        </li>
        <li>
          Routes stored only on your phone: we never see them. They stay on it and are removed when you
          uninstall the app, although the phone&apos;s own backup may include them.
        </li>
      </ul>
      <p>
        If you use the app as a <strong>guest</strong> and only unlink the phone, the account is not
        deleted right away: it deletes itself, with its maps and routes, 30 days after it was last used
        (if other people keep using one of your maps, 30 days after they stop).
      </p>

      <h2>🍪 Cookies</h2>
      <p>
        We only use technical cookies: the session cookie (NextAuth), which keeps you signed in; two from the
        sign-in system, set when you open the website, and other short-lived ones when you sign in with Discord or keep a
        guest&apos;s maps with Discord. Full detail in the{" "}
        <Link href="/legal/cookies">Cookie Policy</Link>.
      </p>

      <h2>🔒 Security</h2>
      <p>
        Everything is served over HTTPS. Passwords are never stored (authentication is delegated to
        Discord OAuth). For phone credentials and map links we only store a fingerprint. We apply reasonable technical
        measures against unauthorized access.
      </p>

      <h2>🧒 Children</h2>
      <p>
        Avalon Tracker is not aimed at children under 14. If you think a child under that age has given us data,
        write to <a href="mailto:privacidad@crintech.pro">privacidad@crintech.pro</a> and we will delete it.
      </p>

      <h2>🔄 Changes to this policy</h2>
      <p>
        If we change this policy, we will publish the new version here, with its date at the top. If the change is
        important, we will also announce it with a visible notice on the website.
      </p>

      <h2>📬 Contact</h2>
      <p>
        <a href="mailto:avalon@crintech.pro">avalon@crintech.pro</a>
      </p>
    </LegalPage>
  );
}
