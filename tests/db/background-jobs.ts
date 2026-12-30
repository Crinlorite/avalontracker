import { vi } from "vitest";

// Ejecuta una vez las tareas que instrumentation.ts programa al arrancar el
// servidor (se capturan sus temporizadores en vez de esperar horas).
export async function runBackgroundJobs(): Promise<void> {
  const { register } = await import("@/instrumentation");
  // Módulos que register() importa: ya cargados, los temporizadores capturados no los frenan.
  await Promise.all([import("@/lib/guest"), import("@/lib/market-prices"), import("@/lib/logger"), import("@/lib/trash"), import("@/lib/audit")]);
  const jobs: (() => unknown)[] = [];
  const capture = ((fn: () => unknown) => { jobs.push(fn); return { unref() {} }; }) as unknown as typeof setTimeout;
  const env = { NEXT_RUNTIME: process.env.NEXT_RUNTIME, AODP_DISABLED: process.env.AODP_DISABLED };
  process.env.NEXT_RUNTIME = "nodejs"; process.env.AODP_DISABLED = "1";
  const st = vi.spyOn(globalThis, "setTimeout").mockImplementation(capture);
  const si = vi.spyOn(globalThis, "setInterval").mockImplementation(capture as unknown as typeof setInterval);
  try { await register(); } finally {
    st.mockRestore(); si.mockRestore();
    for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  for (const job of jobs) await job();
}
