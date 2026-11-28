# Correcciones de la revisión de main

## Objetivo

Resolver lo que quedó pendiente en la revisión de los últimos cambios de `main` (reseñas, correos
en segundo plano y ubicaciones) y dos reglas de negocio que el código no controlaba.

## Cambios en el back

- **Valor en uso.** `common/persistence/valor-en-uso.error.ts` convierte, dentro de los
  repositorios, el rechazo de PostgreSQL al eliminar un valor referenciado (código 23503) en
  `ValorEnUsoError`, igual que `ValorDuplicadoError` con los duplicados. Lo usan las bajas de
  catálogos, provincias y ciudades. Los services siguen respondiendo 409 con el mismo mensaje y
  ya no dependen de TypeORM ni de los códigos de PostgreSQL.
- **Correos en segundo plano.** Si una tarea falla, `ejecutarEnSegundoPlano` registra el tipo y el
  código del error (por ejemplo, `RestError Unauthorized 401`), pero no su texto, que puede
  incluir un email. La baja administrativa de una publicación responde `{ publicacion }`:
  `correoEnviado` valía siempre `null` desde que el correo se envía en segundo plano.
- **Denuncias de reseñas.** Se retiró `DELETE /administracion/resenas/:id/denuncia`, que el
  front ya no usaba. Las denuncias se resuelven con `PATCH …/denuncia/resolucion`, que exige un
  motivo y registra la decisión en el historial.
- **Ciudad de la provincia.** Al crear o editar una publicación, la ciudad tiene que pertenecer a
  la provincia (400). Si la edición cambia solo la provincia, se controla la ciudad actual.
- **Modalidad en uso.** Si una modalidad ya tiene publicaciones, no se puede cambiar si admite
  reservas por fecha (409); el nombre y la descripción se siguen pudiendo editar. Durante el
  control se bloquea la modalidad, para que nadie publique con ella mientras cambia.

## Cambios en el front

- **Ubicaciones.** La sección del panel permite agregar, renombrar y eliminar provincias y
  ciudades con el mismo formato que «Opciones del sistema». Los estilos que comparten las dos
  pantallas pasaron a `admin-catalogos.scss`.
- La baja de publicaciones ya no lee `correoEnviado`, y se quitó `quitarDenuncia` de las reseñas.
- La vista previa (`npm run preview:responsive`) guarda en memoria las altas, ediciones y bajas
  de ubicaciones; una provincia con ciudades no se elimina, como en la API.

## Pruebas

- `modificar-ubicaciones`: una publicación acepta solo una ciudad de su provincia, al crearla y
  al editarla, y una edición sin cambios de ubicación no la toca.
- `gestion-catalogos-admin`: una modalidad sin publicaciones puede cambiar si admite reservas por
  fecha. Con publicaciones, responde 409 y conserva el valor, pero se puede renombrar.
- `segundo-plano` (nuevo): el log incluye el tipo y el código del error, nunca su texto.
- Reseñas: el rechazo de una denuncia se prueba con `resolverDenuncia`, y los guards y el rol, con
  `historialDenuncias`.
- `papelera-publicaciones`: la baja administrativa devuelve solo `publicacion`.

## Verificación realizada

- **Back:** build, `tsc` sin errores en `src/` (los de `test/jest` ya estaban en `main`; les
  faltan los tipos de Jest), `oxlint` sin errores (su única advertencia es anterior, en
  `almacenamiento.service.ts`) y la suite completa (445 tests).
- **Front:** build, `npm test` (70 tests) y la vista previa. Ahí se probaron el alta y la
  edición de una ciudad, el error al eliminar una provincia con ciudades, la pantalla a 375 px sin
  desplazamiento horizontal y que «Opciones del sistema» se vea igual que antes.

## Compatibilidad y alcance

- No cambia el esquema.
- Cambios de contrato:
  - la baja administrativa ya no devuelve `correoEnviado`;
  - se retiró el `DELETE` de denuncias;
  - publicar con una ciudad de otra provincia responde error;
  - cambiar si una modalidad en uso admite reservas por fecha responde error.

  El front no depende de nada de lo que se quitó y sus formularios no envían esas combinaciones.
- El bloqueo de la modalidad no se puede probar con PGlite, que tiene una sola sesión.
