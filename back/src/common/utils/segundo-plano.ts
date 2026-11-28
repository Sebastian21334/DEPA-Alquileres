import { Logger } from '@nestjs/common';

const logger = new Logger('TareasEnSegundoPlano');

/** Ejecuta tareas posteriores al guardado y registra sus fallas sin afectar la respuesta. */
export function ejecutarEnSegundoPlano(tarea: () => Promise<unknown> | undefined, mensajeDeError: string): void {
  void Promise.resolve().then(tarea).catch((error: unknown) => logger.warn(`${mensajeDeError} (${describirFalla(error)})`));
}

/** Identifica la falla por su tipo y su código; omite el mensaje, que puede incluir datos personales. */
function describirFalla(error: unknown): string {
  if (!(error instanceof Error)) return 'falla sin detalle';
  const { code, statusCode, status } = error as { code?: unknown; statusCode?: unknown; status?: unknown };
  const codigo = [code, statusCode ?? status].filter((valor) => typeof valor === 'string' || typeof valor === 'number');
  return [error.name, ...codigo].join(' ');
}
