# Photobook — Arquitectura inicial

**Estado:** propuesta de Fase 1; no desplegada ni aplicada a ninguna base de datos.  
**Rama de trabajo:** `dev`.  
**Fecha:** 2026-12-07.

## 1. Objetivo y alcance

Photobook será un módulo integrado en AI Marketing Manager para administrar sesiones fotográficas, clientes, fotografías y credenciales de acceso a galerías privadas.

En esta etapa el uso administrativo queda limitado al rol existente `Administrador`. El rol `Viewer` no podrá crear sesiones, administrar clientes, cargar fotografías ni administrar credenciales. No se agrega un rol nuevo.

La primera fase define arquitectura, persistencia, seguridad y almacenamiento. No incluye todavía endpoints, pantallas, carga real de archivos, generación de credenciales ni cambios operativos de MinIO.

## 2. Contexto técnico verificado en `dev`

- Backend Node.js + Express, módulos ES.
- PostgreSQL 17 mediante `pg`; conexión central en `Infrastructure/Database/Connection/postgres.js`.
- `executeFunction(name, values)` invoca funciones PostgreSQL `usp_*`.
- Inicializador: `Infrastructure/Database/initialize.js`.
- Almacenamiento MinIO: `Infrastructure/Storage/minio.js`; el adaptador actual sólo comprueba que el bucket configurado exista.
- Bucket actual por defecto: `ai-marketing-manager`.
- Roles existentes: `Administrador` y `Viewer`, definidos en `public.app_user`.
- El inicializador aplica explícitamente tres scripts: fase 2, integración Meta y WhatsApp.

No se ha encontrado una implementación previa de Photobook en el repositorio revisado.

## 3. Arquitectura lógica

Se mantiene Clean Architecture y el sentido de dependencias hacia el núcleo:

1. **Domain:** entidades y reglas invariantes de sesión, cliente, acceso y fotografía.
2. **Application:** casos de uso (administrar sesiones/clientes, emitir/revocar credenciales, registrar/eliminar fotos y consultar galería).
3. **Infrastructure:** repositorios que encapsulan `executeFunction`, adaptador MinIO y servicios de hash/URLs firmadas.
4. **Presentation:** rutas/controladores Express, validación HTTP y middleware JWT/RBAC.

Presentation no debe importar el pool ni ejecutar SQL. Los repositorios llaman exclusivamente a funciones PostgreSQL `usp_photobook_*`; cada función recibe `p_accion` como primer parámetro.

No se deben introducir consultas SQL de negocio en rutas, controladores, casos de uso ni servicios.

## 4. Modelo funcional

- Una sesión puede estar asociada a uno o varios clientes.
- Un cliente puede tener acceso a varias sesiones.
- Cada relación cliente-sesión tiene una credencial y su propio vencimiento/revocación.
- Las fotografías pertenecen a una sesión.
- El acceso público se limita a las sesiones explícitamente asociadas al acceso autenticado.
- No se utiliza el identificador secuencial como secreto ni como autorización.

## 5. Seguridad administrativa

- Toda operación administrativa exige JWT válido y usuario activo.
- El middleware debe exigir el rol exacto `Administrador`.
- La función PostgreSQL vuelve a comprobar que el actor exista, esté activo y tenga rol `Administrador`; el middleware no es la única barrera.
- No se concede ninguna capacidad de administración Photobook a `Viewer`.
- Las contraseñas de clientes se almacenan como hash Argon2id calculado en backend. Nunca se guarda ni registra la contraseña en claro.
- Las credenciales emitidas deben ser aleatorias, de alta entropía, mostrarse una sola vez y almacenarse como hash; su revocación debe invalidar accesos futuros.
- Las respuestas de errores públicos no deben revelar si un cliente, sesión o credencial existe.
- Aplicar rate limiting al login público y límites de tamaño/tipo de archivo al upload.
- Registrar eventos administrativos relevantes sin incluir contraseñas, tokens ni URLs firmadas.

## 6. Seguridad del almacenamiento

- Objetos Photobook privados; no hacer público el bucket compartido.
- La clave del objeto se genera en backend y no deriva del nombre original ni de IDs predecibles.
- No enviar credenciales permanentes de MinIO al navegador.
- La descarga/visualización requiere validar la credencial de cliente y su relación vigente con la sesión.
- El backend puede emitir URL prefirmada de corta duración después de autorizar cada recurso; alternativamente puede transmitir el objeto. La elección se implementará y probará en una fase posterior.
- Validar MIME real, extensión permitida, tamaño, nombre normalizado y límites por sesión.
- Eliminar metadatos EXIF sensibles cuando el flujo de procesamiento lo requiera y se haya definido una política explícita.
- No cambiar ahora el bucket ni las credenciales MinIO existentes.

## 7. Persistencia y privilegios — riesgo identificado

El inicializador actual concede al usuario runtime `SELECT, INSERT, UPDATE, DELETE` sobre todas las tablas de `public` y `EXECUTE` sobre todas las funciones. Por tanto, revocar privilegios de tabla dentro del script Photobook no sería suficiente: el inicializador volvería a concederlos después.

**Bloqueo de seguridad antes de activar Photobook:** modificar y probar el mecanismo de grants para que el rol runtime sólo tenga los privilegios estrictamente necesarios y ejecute las funciones Photobook autorizadas. Esta modificación debe analizar el impacto sobre Auth, Meta, WhatsApp y los demás módulos; no se incluye en esta propuesta inicial.

El script SQL propuesto no se agrega todavía a la lista `schemaFiles` del inicializador y no debe ejecutarse manualmente.

## 8. Integración MinIO

El adaptador actual sólo ofrece health check. En una fase posterior se extenderá mediante una interfaz de almacenamiento con operaciones acotadas (put, get/stream, remove y presignedGet) sin filtrar el cliente MinIO hacia Application o Presentation.

Se reutiliza inicialmente la infraestructura MinIO existente, sin crear otro contenedor ni otro stack. El uso del bucket actual para Photobook queda condicionado a definir una política privada y revisar el impacto sobre objetos de otros módulos. No se presupone que el bucket actual tenga una política pública o privada concreta; debe verificarse en el entorno.

## 9. Fases

1. **Diseño:** arquitectura, modelo, SQL propuesto, privilegios y plan de migración.
2. **Administración:** sesiones, grupos/clientes y casos de uso exclusivos de Administrador.
3. **Fotografías:** upload seguro a MinIO y metadatos.
4. **Credenciales:** emisión, hash, vencimiento y revocación.
5. **Portal público:** autenticación de cliente y autorización por sesión.
6. **Galería:** visualización, orden y descargas.
7. **Validación:** pruebas de RBAC, aislamiento entre clientes, expiración, abuso, tipos/tamaños, rendimiento y regresión.

## 10. Criterios para cerrar Fase 1

- Arquitectura y modelo revisados.
- SQL propuesto revisado contra el esquema real.
- Estrategia de privilegios compatible con el inicializador.
- Diseño MinIO privado documentado.
- Plan de migración aditivo y rollback documentados.
- Ninguna migración aplicada ni cambio de infraestructura ejecutado en producción.
