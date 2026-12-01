// Política de privacidad: el apartado «Borrar tu cuenta» cuenta lo que hace el servicio.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(__dirname, "../../src/app/legal/privacy/page.tsx"), "utf8");
const es = src.slice(src.indexOf("function Spanish()"), src.indexOf("function English()"));
const en = src.slice(src.indexOf("function English()"));
const section = (text: string) => text.slice(text.indexOf('id="borrar-cuenta"'), text.indexOf("🍪")).replace(/\s+/g, " ");

describe("política: borrar tu cuenta", () => {
  it("el ancla no cambia y está en los dos idiomas", () => {
    expect(src.match(/<h2 id="borrar-cuenta" className="scroll-mt-36 md:scroll-mt-20">/g)).toHaveLength(2);
    expect(es).toContain('id="borrar-cuenta"'); expect(en).toContain('id="borrar-cuenta"');
  });

  it("las tres fechas de actualización coinciden y son posteriores a la versión anterior", () => {
    const iso = /UPDATED_ISO = "(\d{4})-(\d{2})-(\d{2})"/.exec(src)!;
    expect(src).toContain(`updated="Actualizado: ${iso[3]}/${iso[2]}/${iso[1]}"`);
    expect(src).toContain(`updated="Last updated: ${iso[1]}-${iso[2]}-${iso[3]}"`);
    expect(`${iso[1]}-${iso[2]}-${iso[3]}` > "2026-09-27").toBe(true);
  });

  it("español: botón en la app y en el Perfil, 14 días, anular, correo solo desde el de la cuenta, copias e invitados", () => {
    const s = section(es);
    for (const must of ["Solicitar el borrado de mi cuenta", "Perfil", "14 días", "anular", "desde la dirección de correo de tu cuenta", "un código", "papelera", "7 días", "saltos que añadiste", "copias de seguridad", "como máximo 7 meses", "invitado", "30 días"]) {
      expect(s, must).toContain(must);
    }
    expect(s).not.toContain("plazo máximo de 30 días");
    expect(s).not.toContain("se queda en ese mapa, pero sin tu nombre");
    expect(s).not.toContain("90 días");
  });

  it("inglés: lo mismo", () => {
    const s = section(en);
    for (const must of ["Request deletion of my account", "Profile", "14 days", "cancel", "from the email address of your account", "a code", "trash", "7 days", "hops you added", "backups", "7 months at most", "guest", "30 days"]) {
      expect(s, must).toContain(must);
    }
    expect(s).not.toContain("within 30 days at most");
    expect(s).not.toContain("stays in that map, but without your name");
    expect(s).not.toContain("90 days");
  });

  it("los enlaces que creaste dejan de funcionar y quien entró por ellos pierde el acceso, en los dos idiomas", () => {
    expect(section(es)).toContain("Los enlaces para compartir que creaste dejan de funcionar, y quien entró a un mapa por uno de ellos deja de tener acceso.");
    expect(section(en)).toContain("The share links you created stop working, and anyone who joined a map through one of them loses access.");
  });

  it("«Retención» dice los mismos plazos en los dos idiomas: 7 meses para el identificador y para las copias", () => {
    const flat = (t: string) => t.replace(/<[^>]+>/g, "").replace(/\s+/g, " "); // sin etiquetas: cada viñeta empieza con <strong>…</strong>
    expect(flat(es)).toContain("se conservan 7 meses después de cerrarla"); expect(flat(es)).toContain("Copias de seguridad de la base de datos: como máximo 7 meses.");
    expect(flat(en)).toContain("are kept for 7 months after the request is closed"); expect(flat(en)).toContain("Database backups: 7 months at most.");
    expect(flat(src)).not.toMatch(/90 días|90 days/);
  });

  it("«Cesión a terceros» nombra Google Drive, donde van las copias cifradas", () => {
    const flat = (t: string) => t.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    expect(flat(es)).toContain("Google Drive — guarda las copias de seguridad de la base de datos, cifradas antes de salir de nuestras máquinas; la clave solo la tenemos nosotros.");
    expect(flat(en)).toContain("Google Drive — stores the database backups, encrypted before they leave our machines; only we hold the key.");
  });
});
