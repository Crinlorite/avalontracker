// Las pantallas usan el diccionario: ninguna clave inventada ni texto fijo.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { translations, translate } from "@/i18n/translations";

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
const parse = (f: string) => ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const walk = (n: ts.Node, visit: (n: ts.Node) => void) => { visit(n); ts.forEachChild(n, (c) => walk(c, visit)); };

const SCREENS = ["src/app/(auth)", "src/components/routes", "src/components/graph", "src/components/clan", "src/components/layout"].flatMap(files);

describe("uso del diccionario", () => {
  it("toda clave literal que se pinta existe en inglés", () => {
    const missing: string[] = [];
    for (const f of [...files("src/app"), ...files("src/components")]) {
      const src = parse(f);
      if (!src.text.includes("useLanguage")) continue;
      walk(src, (n) => {
        if (!ts.isCallExpression(n) || !["t", "apiErrorText", "thrownText"].includes(n.expression.getText())) return;
        for (const a of n.arguments) walk(a, (x) => {
          if (ts.isStringLiteral(x) && /^[a-zA-Z]+(\.[a-zA-Z0-9_]+)+$/.test(x.text) && !(x.text in translations.en)) missing.push(`${f}: ${x.text}`);
        });
      });
    }
    expect(missing).toEqual([]);
  });

  it("las pantallas de la app no llevan texto en español fijo", () => {
    const found: string[] = [];
    const spanish = /[áéíóúñ¿¡]|\b(ruta|rutas|zona|borrar|guardar|cancelar|cargando|nueva|añadir|sin|miembros|papelera)\b/i;
    for (const f of SCREENS) walk(parse(f), (n) => {
      if ((ts.isJsxText(n) || ts.isStringLiteral(n) || ts.isTemplateLiteralToken(n)) && spanish.test(n.text) && !ts.isImportDeclaration(n.parent)) found.push(`${f}: ${n.text.trim()}`);
    });
    expect(found.filter((x) => !x.includes("Sidebar.tsx: Idioma · Language"))).toEqual([]);
  });

  it("sustituye números y nombres con símbolos especiales", () => {
    expect(translate("en", "members.title", { count: 3 })).toBe("Members (3)");
    expect(translate("en", "settings.title", { name: "$& $1" })).toBe("Settings for $& $1");
  });
});
