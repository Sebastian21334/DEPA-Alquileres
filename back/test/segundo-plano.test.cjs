const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Logger } = require('@nestjs/common');
const { ejecutarEnSegundoPlano } = require('../dist/common/utils/segundo-plano');

test('una tarea en segundo plano que falla registra el tipo y el código del error, sin su mensaje', async () => {
  const avisos = [];
  const original = Logger.prototype.warn;
  Logger.prototype.warn = function (mensaje) { avisos.push(mensaje); };
  try {
    const rechazo = Object.assign(new Error('Destinatario persona@example.invalid rechazado'), { name: 'RestError', code: 'Unauthorized', statusCode: 401 });
    ejecutarEnSegundoPlano(async () => { throw rechazo; }, 'No se pudo enviar el aviso');
    ejecutarEnSegundoPlano(async () => { throw new Error('persona@example.invalid'); }, 'No se pudo enviar el resumen');
    ejecutarEnSegundoPlano(() => { throw 'persona@example.invalid'; }, 'No se pudo enviar el recordatorio');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(avisos.sort(), [
      'No se pudo enviar el aviso (RestError Unauthorized 401)',
      'No se pudo enviar el recordatorio (falla sin detalle)',
      'No se pudo enviar el resumen (Error)',
    ]);
  } finally {
    Logger.prototype.warn = original;
  }
});
