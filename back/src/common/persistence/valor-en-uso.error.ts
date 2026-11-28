export class ValorEnUsoError extends Error {
  constructor(cause: unknown) {
    super('El valor está referenciado por otros registros', { cause });
  }
}

/**
 * Traduce la violación de una clave foránea de PostgreSQL (23503) al eliminar,
 * dentro de la capa de datos. El resto de los errores se propaga sin cambios.
 */
export async function eliminarSiNoEstaEnUso(accion: () => Promise<unknown>): Promise<void> {
  try {
    await accion();
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23503') throw new ValorEnUsoError(error);
    throw error;
  }
}
