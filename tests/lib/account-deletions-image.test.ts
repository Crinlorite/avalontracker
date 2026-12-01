// El script de borrados corre dentro de la imagen de producción con tsx: solo puede
// importar lo que la imagen copia, y sin el alias «@/» (allí no hay tsconfig).
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";

const root = join(__dirname, "../..");
const portable = readdirSync(join(root, "src/lib/account-deletion")).filter((f) => f.endsWith(".ts")).map((f) => `src/lib/account-deletion/${f}`);
const files = ["scripts/account-deletions.ts", ...portable];
const imports = (file: string) => {
  const src = readFileSync(join(root, file), "utf8");
  return [...src.matchAll(/(?:from|import)\s+["']([^"']+)["']/g), ...src.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
};

describe("script de borrados dentro de la imagen", () => {
  it("el módulo portátil tiene sus seis ficheros", () => {
    expect(portable.map((f) => f.split("/").pop()).sort()).toEqual(["anchor-author.ts", "deadline.ts", "delete-account.ts", "ghost.ts", "requests.ts", "run.ts"]);
  });
  it("solo importa módulos de Node, el adaptador de Postgres, el cliente generado y el módulo portátil", () => {
    for (const file of files) for (const spec of imports(file)) {
      if (spec.startsWith("node:") || spec === "@prisma/adapter-pg") continue;
      expect(spec.startsWith("."), `${file} importa «${spec}»`).toBe(true);
      const target = relative(root, resolve(root, dirname(file), spec));
      expect(/^src\/(lib\/account-deletion|generated\/prisma)\//.test(target), `${file} importa «${spec}» (${target})`).toBe(true);
    }
  });
  it("la imagen copia el módulo portátil", () => {
    expect(readFileSync(join(root, "Dockerfile"), "utf8")).toContain("COPY --from=builder /app/src/lib/account-deletion ./src/lib/account-deletion");
  });
  it("el script antiguo ya no existe y los README nombran el nuevo", () => {
    expect(existsSync(join(root, "scripts/delete-account.ts"))).toBe(false);
    for (const readme of ["README.md", "README.en.md"]) {
      const text = readFileSync(join(root, readme), "utf8");
      expect(text).toContain("scripts/account-deletions.ts"); expect(text).not.toContain("delete-account.ts");
      expect(text).toContain("/api/v1/me/deletion-request"); expect(text).toContain("/api/v1/deletion-status");
    }
  });
});
