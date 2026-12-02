# Verificar y completar las migraciones

`synchronize` está apagado: la estructura de la base sale solo de `migrations/`.
`scripts/migraciones/orden.cjs` define el orden en que se aplican sobre una base vacía,
el mismo que usa la base de pruebas, y clasifica las migraciones anteriores al esquema
inicial (ya incluidas en él) y las reemplazadas. Cada migración nueva se agrega a ese
orden y a `test/soporte/postgres-pruebas.cjs`: `npm run test:migraciones` falla si un
archivo queda sin clasificar, si la base de pruebas difiere de las migraciones o si una
entidad necesita una tabla o una columna que ninguna migración crea.

Desde `back/`, con la base de `back/.env`:

```sh
npm run db:verificar-esquema          # solo lee: informa qué falta y qué migración lo resuelve
node scripts/migrar.cjs --verificar   # simula: aplica lo que falta y lo deshace
npm run db:migrar                     # aplica lo que falta en una transacción y vuelve a verificar
```

La verificación arma en memoria (PGlite) el esquema de todas las migraciones y lo compara
con la base: tablas, columnas (tipo y nulos), restricciones e índices por su definición,
tipos enumerados y las filas de `ambito`, `estado` y `configuracion_comision`. Es un error
lo que falta, lo que difiere y lo que una migración retira pero sigue en la base; cada error
indica la migración que lo resuelve. Los valores por defecto y lo que no crea ninguna
migración son advertencias. Las conversiones de tipo y los paréntesis se ignoran al
comparar, porque cada versión de PostgreSQL escribe distinto la misma expresión. Las
migraciones que solo cambian datos (`reconciliar-liquidaciones` y `nombres-archivos-utf8`)
no se pueden comprobar por la estructura. No imprime la cadena de conexión.

`db:migrar` aplica solo las migraciones con errores, en orden y dentro de una transacción
con bloqueo. Si después queda alguna diferencia, deshace todo. No aplica el esquema
inicial: una base vacía se prepara con `npm run db:inicializar`. Antes de guardar, conviene
simular con `--verificar`.

# Apelaciones de bloqueo

Antes de arrancar esta versión, ejecutar `npm run db:apelaciones-bloqueo` desde
`back/` con el `DATABASE_URL` del entorno configurado en `back/.env`.
La migración se puede repetir y conserva los bloqueos existentes. Cuando el
motivo o el administrador original no están registrados, se muestran como
datos no disponibles.

# Publicaciones eliminadas y reservas vigentes (2026-11-11)

Con el backend detenido, ejecutar desde `back`:

```sh
npm run db:publicaciones-eliminadas
```

Agrega `publicacion.eliminada` sin borrar datos y se puede ejecutar nuevamente.
Aplicarla también después de inicializar una base nueva, antes de iniciar esta
versión (`synchronize: false`). La eliminación conserva las fotos, el calendario,
los mensajes y la relación con las reservas. Las publicaciones eliminadas no
aparecen en el catálogo, favoritos ni listados por anunciante y no admiten
reactivación, nuevas reservas, presupuestos ni mensajes.

El detalle requiere una sesión válida y una reserva propia no cancelada ni
finalizada cuyo último día no haya pasado en Argentina. Admite pagos aprobados
y pagos pendientes que aún no vencieron. Al finalizar, cancelar o vencer la
última reserva vigente de ese inquilino, el enlace deja de estar disponible para
él; el historial de la reserva se conserva. Las eliminaciones físicas anteriores
a esta versión no pueden recuperar automáticamente la publicación perdida.

La galería y el calendario aplican la misma autorización que el detalle. Las
ediciones, el orden y el borrado de fotos y los envíos de mensajes vuelven a
comprobar la baja al escribir, para no modificar una publicación eliminada
mientras la solicitud estaba en curso. Las operaciones internas de reservas
anteriores conservan su acceso al calendario.

El comando exige un certificado TLS válido para conexiones remotas y no
imprime la cadena de conexión ante errores. Las bases locales conservan su
configuración de conexión.

# Liquidaciones de reservas (2026-11-12)

Con el backend detenido y sobre una copia o base descartable, ejecutar desde `back/`:

```sh
node scripts/liquidaciones.cjs
npm run db:liquidaciones
```

El primer comando informa si existe `public.liquidacion` y cuántas filas hay. El
segundo aplica `20261112-liquidaciones.sql` en una transacción con bloqueo. La
migración crea el registro auditable de la liquidación, completa una fila por
reserva desde `reserva.estado_liquidacion` y no modifica ni elimina columnas de
`reserva`. Es repetible: la segunda ejecución conserva las filas y los datos ya
registrados por la aplicación. Si el catálogo `ambito`/`estado` todavía no
existe, el runner aplica antes las migraciones de cancelaciones y de estados por
ámbito.

`reserva.estado_liquidacion` se mantiene como caché de compatibilidad; la
entidad `Liquidacion` es la fuente de auditoría.

# Causa de cancelación de reservas por bloqueo

Después de aplicar la migración de cancelaciones y devoluciones, ejecutar desde
`back`, con el backend detenido, `npm run db:causa-cancelacion-reserva`. La
migración agrega `reserva.causa_cancelacion` e identifica los bloqueos históricos
por el actor y el prefijo del motivo. Se puede repetir.

# Cancelaciones, devoluciones, reclamos y contracargos

Para habilitar el circuito del ítem 14, con el backend detenido y sobre una
copia o base descartable, ejecutar `npm run db:cancelaciones-devoluciones` desde `back/`.
La primera migración, `20261104-cancelaciones-devoluciones.sql`, agrega las tablas `solicitud_cancelacion`,
`reembolso`, `disputa`, `reclamo_reserva`, `reclamo_evidencia` y
`reclamo_mensaje`, además de las columnas de cancelación y reembolso.
La migración `20261110-estados-por-ambito.sql` crea los catálogos `ambito` y
`estado` y migra los estados persistidos de reservas, solicitudes de
cancelación, reembolsos, reclamos, verificación de anunciantes y disputas.
Acepta bases con el enum de disputas y bases con el catálogo histórico
`estado_disputa`. El comando es repetible, conserva los códigos existentes y
mantiene el índice de una sola solicitud de cancelación pendiente por reserva.

Para el contenedor privado de evidencias configurar `AZURE_RECLAMOS_CONTAINER` (por defecto `reclamos`).

# Inicializar una base nueva desde back/.env

Para una base vacía (por ejemplo, una base de pruebas en Neon), configurar
`DATABASE_URL` en `back/.env` y ejecutar desde `back`:

```sh
npm run db:inicializar
```

El comando lee la conexión directamente de ese archivo y aplica
`20261102-esquema-inicial.sql` en una transacción. Crea 21 tablas con sus tipos,
secuencias, índices y relaciones, sin cargar registros. Incluye el retiro del
catálogo obsoleto de métodos de pago. No necesita `pg_dump` ni `psql` instalados.

Solo admite un esquema `public` vacío. Si ya encuentra tablas u otros objetos,
rechaza la operación sin reemplazarlos. No ejecutar esta inicialización sobre
una base existente; para ella corresponden las migraciones incrementales.

Para consultar el estado sin cambios, ejecutar `node scripts/inicializar-base.cjs`.
Para probar la creación completa y revertirla al finalizar, ejecutar
`node scripts/inicializar-base.cjs --verificar`.

La migración inicial es una copia de la estructura disponible al 02/11/2026.
Después de inicializar, aplicar las migraciones de esta versión, incluida
`npm run db:cancelaciones-devoluciones`, y cargar los datos base.
Se conserva `synchronize: false` en la aplicación.

# Cargar datos base

Con el esquema de esta versión migrado y `DATABASE_URL` configurada en
`back/.env` para el entorno que se quiere preparar, ejecutar desde `back`:

```sh
npm run db:seed
```

La seed carga los roles `Administrador` e `Inquilino`, los ámbitos y estados,
las monedas, modalidades, tipos de anunciante y propiedad, y las provincias y
localidades. Se puede repetir: inserta lo faltante y conserva los valores
existentes. Informa cuántas filas agregó por tabla. Al arrancar, el backend
comprueba que los roles y estados obligatorios estén disponibles.

Las ubicaciones vienen de una copia local de
[GeoRef, Dirección de Datos Abiertos de Argentina](https://www.argentina.gob.ar/georef/descarga-de-la-base-completa),
bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Se agrupan los
registros por provincia, departamento y nombre. Los homónimos de distintos
departamentos incluyen el departamento en su nombre visible.

El primer administrador se crea mediante el registro del sistema. Los datos
ficticios de rendimiento se cargan por separado con `npm run db:datos-rnf8`
en el entorno de pruebas.

# Unicidad del calendario y concurrencia de reservas

Para separar la prueba de vida de la revisión manual de identidad, aplicar
`20261028-verificacion-identidad.sql` según [estas instrucciones](../docs/verificacion-identidad.md).

Para cotizaciones históricas y conversión USD → ARS, aplicar además
`20261027-cotizaciones-cobros.sql` según [estas instrucciones](../docs/cotizaciones-cobros.md).

Para habilitar también el cambio de fechas desde la web y sus avisos al anunciante,
ver [la política y migración de reprogramaciones](../docs/reprogramaciones.md).

Antes de iniciar esta versión con una base existente, detener el backend y,
desde `back`, ejecutar:

```sh
node scripts/calendario-unico.cjs
npm run db:calendario-unico
```

El primer comando informa fechas duplicadas o sin publicación. El segundo aplica
`20261027-calendario-unico.sql` dentro de una transacción con bloqueo de tabla.
Si encuentra esos problemas, revierte y exige revisar los datos; nunca borra ni
fusiona filas. La migración es repetible. Aplicarla antes de arrancar: el backend
tiene `synchronize: false` y no actualiza el esquema automáticamente.

Las escrituras de calendario usan una misma transacción para reserva y fechas.
Se bloquea la reserva existente antes de modificarla, luego la publicación y
las fechas en orden ascendente. El bloqueo por publicación también coordina la
creación de días ausentes y evita invertir el orden entre rangos al reprogramar.
Publicaciones diferentes pueden modificarse en paralelo. Los correos se envían
fuera de la transacción y solo actualizan sus indicadores de envío.

# Retiro del catálogo de métodos de pago

Para la política por eventos de eliminación de DNI, rostro y constancias,
ver [preparación, migración y requisitos de Azure](../docs/eliminacion-documentos.md).

Los pagos se gestionan mediante Mercado Pago Checkout Pro. El medio confirmado
se conserva en `pago.payment_method_id`; ya no existe un catálogo propio ni una
relación desde `reserva`.

Con el back detenido, desde `back`:

```sh
node scripts/retirar-metodo-pago.cjs
npm run db:retirar-metodo-pago
```

La primera instrucción consulta el estado. La segunda aplica la migración
`20261009-retirar-metodo-pago.sql` a la base configurada en `.env`.

El runner guarda un respaldo local en `backups` antes de eliminar el catálogo y
la columna. Conserva los valores antiguos y sus definiciones para una eventual
restauración. Usa una transacción, no elimina dependencias con `CASCADE` y compara
el contenido de las reservas (excluyendo la columna retirada) y de los pagos
antes y después. Puede ejecutarse nuevamente sin duplicar cambios.

Aplicar la migración antes de arrancar esta versión. El proyecto usa
`synchronize: false`: los cambios de esquema requieren migraciones explícitas.

Para documentación diferenciada de inmobiliarias, ver [el flujo y su migración](../docs/documentacion-inmobiliaria.md).

# Portada y orden de imágenes (2026-11-04)

Antes de desplegar el backend con esta funcionalidad, ejecutar desde `back`:

```sh
npm run db:orden-imagenes
```

Usa `DATABASE_URL` (entorno o `back/.env`). Agrega `imagen.orden` y conserva el orden
histórico por ID, incluida la portada. Es reejecutable y no borra fotos ni cambia
órdenes guardados previamente. Aplicar también después de inicializar una base nueva.

# CUIT/CUIL y email únicos entre cuentas vigentes (RN-37)

Una cuenta dada de baja libera su email y, si es Anunciante, su CUIT/CUIL, para
que la persona pueda registrarse de nuevo. Los valores originales se conservan en
`usuario.email_historico` y `anunciante.cuit_cuil_historico`, y siguen
identificándola en el historial (por ejemplo, en el detalle de una reserva).

La migración `20261104-cuit-email-historicos.sql`:

- agrega `anunciante.cuit_cuil_historico` y `usuario.email_historico`, y permite
  `usuario.email` en null;
- mueve al histórico el email y el CUIT/CUIL de las cuentas que ya estaban dadas de baja;
- crea el índice único `uq_anunciante_cuit_cuil_digitos`, que compara solo los
  dígitos del CUIT/CUIL (con o sin guiones), también para inmobiliarias.

Si encuentra CUIT/CUIL repetidos entre cuentas vigentes, se revierte y los lista:
nunca fusiona ni modifica esos datos. Con el back detenido, desde `back`:

```sh
node scripts/cuit-email-historicos.cjs
npm run db:cuit-email-historicos
```

El primer comando informa qué se movería y si hay repetidos, sin cambios. El
segundo aplica la migración en una transacción. Es repetible. En una base nueva,
aplicarla después de `npm run db:inicializar`.

# Pausa de actividades del anunciante (F-08)

Desde `back`, ejecutar `npm run db:pausa-actividades` antes de iniciar esta
versión del backend sobre una base existente. El comando aplica
`20261116-pausa-actividades.sql` a la base de `DATABASE_URL` (entorno o
`back/.env`). Es reejecutable. Las bases nuevas creadas con el esquema
inicial ya incluyen la columna.

# Recuperación de cuentas dadas de baja (T09)

Desde `back`, ejecutá `npm run db:reactivacion-cuenta` antes de iniciar
esta versión del backend. El comando aplica una migración reejecutable de
`usuario` a la base configurada en `DATABASE_URL`.

El registro ofrece recuperar la cuenta o crear una nueva con el mismo email
cuando la baja se confirmó desde el perfil con esta versión. Las bajas
anteriores conservan su historial y permiten reutilizar el email. El origen
de esas bajas no quedó registrado en la base.

# Avisos de liquidación disponible (T35)

Antes de iniciar esta versión del backend, ejecutar `npm run db:liquidaciones` desde
`back`. La migración `20261121-avisos-liquidacion-disponible.sql` registra por
separado los avisos de disponibilidad enviados a Administración y al anunciante.
Es reejecutable y conserva las liquidaciones existentes.

Los avisos de disponibilidad se registran antes de intentar el envío y no se
reintentan automáticamente. Si el proveedor falla o el proceso se interrumpe,
consultar los registros y el panel de liquidaciones para revisar el caso.

# Comprobante del reembolso por transferencia (T44 y T56)

Antes de iniciar esta versión del backend, ejecutar `npm run db:comprobante-reembolso`
desde `back`. La migración `20261123-comprobante-reembolso.sql` agrega a `reembolso`
las columnas `comprobante_url`, `comprobante_nombre` y `observacion_transferencia`. Los
reembolsos existentes quedan sin comprobante ni observación. Es reejecutable: si ya se
aplicó la versión de T44, volver a correrla agrega solo la observación.

El comprobante del pago al anunciante (T56) se guarda dentro de `liquidacion.pagos_anunciante`
(jsonb) y no requiere migración.

# Imágenes adjuntas a los mensajes de un reclamo (T49)

Antes de iniciar esta versión del backend, ejecutar `npm run db:imagenes-mensajes-reclamo`
desde `back`. La migración `20261123-imagenes-mensajes-reclamo.sql` agrega a
`reclamo_evidencia` la columna `id_mensaje`, que une cada imagen al mensaje del chat con
el que se envió. Las imágenes existentes quedan sin mensaje y se muestran con la
descripción del reclamo. Es reejecutable.

# Pedido de reinicio del código de alojamiento (T34)

Antes de iniciar esta versión del backend, ejecutar `npm run db:cancelaciones-devoluciones`
desde `back`. La migración `20261122-reinicio-codigo-alojamiento.sql` agrega al catálogo
la categoría de reclamo `CODIGO_BLOQUEADO` y las resoluciones `REINICIAR_CODIGO` y
`CONFIRMAR_INGRESO`. Solo inserta valores nuevos y es reejecutable. Si se prefiere,
`npm run db:seed` también completa estos valores.

# Historial de bloqueos

Antes de iniciar esta versión ejecutar `npm run db:apelaciones-bloqueo` desde
`back`. La migración agrega el historial y recupera el último bloqueo de las
cuentas actualmente desbloqueadas cuando todavía existe su detalle. Los bloqueos
anteriores que ya fueron reemplazados no pueden reconstruirse. Es reejecutable.

# Fechas con zona horaria

Ejecutar `npm run db:fechas-con-zona-horaria` desde `back` (también después de inicializar una
base nueva). La migración `20261123-fechas-con-zona-horaria.sql` pasa a `timestamptz` las 30
columnas de fecha y hora que eran `timestamp` sin zona horaria. Antes, `now()` de la base guardaba
la hora UTC y el backend la hora local de su máquina, y al leerlas aparecían corridas 3 horas.
Los valores existentes se interpretan así: con microsegundos vienen de `now()` y están en UTC; los
que escribió el backend se toman como UTC si no quedan antes de una referencia exacta de la misma
fila (su creación o un `timestamptz`), y si no, como hora argentina. Lo que un backend en UTC
escribió sin referencia, como los mensajes del chat, puede quedar corrido 3 horas. Es reejecutable:
solo convierte las columnas que siguen sin zona horaria.

# Vencimiento de la verificación de correo

Ejecutar `npm run db:vencimiento-verificacion` desde `back` (también después de inicializar una
base nueva). La migración `20261123-vencimiento-verificacion.sql` agrega
`usuario.token_verificacion_expira`: el enlace de verificación vence a las 24 horas, se usa una sola
vez y reenviarlo invalida el anterior. Los enlaces enviados antes de la migración quedan vencidos;
la cuenta pide uno nuevo desde el inicio de sesión. Es reejecutable.

# Motivo de la resolución de un reclamo

Ejecutar `npm run db:motivo-resolucion-reclamo` desde `back` (también después de inicializar una
base nueva). La migración `20261124-motivo-resolucion-reclamo.sql` agrega
`reclamo_reserva.motivo_resolucion`, el motivo que escribe el admin al resolver y que ven las dos
partes. Los reclamos ya resueltos con devolución lo toman del motivo de su reembolso; los resueltos
sin devolución quedan sin motivo, porque no se guardaba en un lugar confiable. Es reejecutable.

# Nombres de archivos con acentos y símbolos

Desde esta versión, la subida lee en UTF-8 el nombre original de los comprobantes y de las imágenes
de reclamos. Antes se leía como latin1 y una «—» se guardaba como «â€”». Para reparar los nombres
ya guardados, ejecutar `node scripts/nombres-archivos-utf8.cjs` (solo informa cuántos hay) y después
`npm run db:nombres-archivos-utf8` desde `back`. La migración `20261124-nombres-archivos-utf8.sql`
corrige `reembolso.comprobante_nombre`, `reclamo_evidencia.nombre_archivo` y el `comprobanteNombre` de
cada pago en `liquidacion.pagos_anunciante`. Es reejecutable: un nombre bien guardado queda igual.

# Mensajes de reclamos escritos desde Administración

Antes de iniciar esta versión del backend, ejecutar `npm run db:mensajes-reclamo-administracion` desde
`back` (también después de inicializar una base nueva). La migración
`20261125-mensajes-reclamo-administracion.sql` agrega `reclamo_mensaje.como_administracion`, que indica
si el mensaje se escribió desde el panel de Administración. El chat del reclamo muestra «Admin» solo en
esos mensajes: un administrador que es inquilino o anunciante de la reserva aparece con ese rol cuando
escribe desde su propio chat. Los mensajes anteriores se marcan según su autor: los de quien no es parte
de la reserva quedan como escritos desde Administración. Es reejecutable.

# Retiro de las notas internas de reclamos

Esta versión quita las notas internas del chat de reclamos: todos los mensajes los ven las partes y la
Administración. Apenas se inicie esta versión del backend, ejecutar
`npm run db:retirar-notas-internas-reclamo` desde `back` (también después de inicializar una base nueva).
La migración `20261126-retirar-notas-internas-reclamo.sql` borra las notas internas que quedaran, para no
mostrárselas a las partes, y retira `reclamo_mensaje.visible_para`, su clave foránea al catálogo, el tipo
`reclamo_mensaje_visibilidad_enum` y el ámbito `RECLAMO_VISIBILIDAD`. Las versiones anteriores del backend
no inician sin ese ámbito. Es reejecutable.

# Reseñas de publicaciones y perfiles

Con el backend detenido y sobre una copia o base descartable, ejecutar desde `back`:

```sh
npm run db:resenas
```

La migración `20261126-resenas.sql` crea `resena` y `resena_imagen`, agrega
`cantidad_resenas` y `promedio_resenas` a `publicacion` y `anunciante`, agrega las
columnas de denuncia (`denunciada`, `motivo_denuncia`, `denunciada_por`,
`fecha_denuncia`), elimina las reseñas de publicaciones de Largo Plazo y recalcula
las cachés desde las reseñas visibles. Es reejecutable. En Neon no hay reseñas
activas al aplicar esta versión, por lo que el borrado de Largo Plazo no destruye
datos reales.

Para probar el flujo manual con datos precargados:

```sh
npm run db:datos-resenas
```

El script es idempotente, crea usuarios, publicaciones, estadías terminadas,
reseñas, una denuncia y sus imágenes demo, e imprime la contraseña y los IDs de
las cuentas. Solo permite hosts locales por defecto; para una base remota exige
`DEPA_PERMITIR_DEMO_REMOTA=si`. No aplicarlo sobre Neon sin confirmación y
respaldo. Los detalles funcionales están en `back/docs/resenas.md`.
