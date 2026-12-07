# Photobook — Aprovisionamiento MinIO

Este procedimiento es un requisito previo para habilitar cargas y galerías en un despliegue. **No ejecuta ni aplica cambios por sí mismo.** No usar las credenciales root de MinIO en el backend Photobook.

## 1. Bucket privado

Crear el bucket `photobook-private` en el MinIO existente.

- Mantener acceso anónimo deshabilitado.
- No añadir políticas públicas.
- No reutilizar el bucket `ai-marketing-manager`.
- No publicar los puertos 9000/9001 hacia Internet.

## 2. Política mínima para la cuenta de servicio

Crear una política limitada al bucket Photobook:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket", "s3:GetBucketLocation"],
      "Resource": ["arn:aws:s3:::photobook-private"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": ["arn:aws:s3:::photobook-private/*"]
    }
  ]
}
```

Crear una cuenta de servicio MinIO independiente, asociarle únicamente esta política y generar sus propias claves. Guardar las claves en el gestor de secretos o `.env` del servidor; nunca en Git ni en el frontend.

## 3. Variables del backend

Configurar en el entorno del despliegue:

```dotenv
PHOTOBOOK_MINIO_ACCESS_KEY=<access-key-de-la-cuenta-de-servicio>
PHOTOBOOK_MINIO_SECRET_KEY=<secret-key-de-la-cuenta-de-servicio>
PHOTOBOOK_MINIO_BUCKET=photobook-private
PHOTOBOOK_PUBLIC_MEDIA_BASE_URL=https://agency.jlcreativestudio.agency
PHOTOBOOK_PORTAL_JWT_TTL_SECONDS=900
```

`PHOTOBOOK_PUBLIC_MEDIA_BASE_URL` debe ser el origen HTTPS de la aplicación, sin ruta ni slash final. Las URLs firmadas duran 300 segundos.

## 4. Proxy de medios

Nginx sirve `/photobook-media/` y reenvía las solicitudes a MinIO por la red Docker interna `minio-proxy`. El proxy elimina ese prefijo y envía `Host: minio:9000`, que corresponde al host incluido en la firma de MinIO.

No publicar MinIO directamente. La ruta del proxy no vuelve público el bucket: sólo permite descargar objetos cuando la firma y expiración de MinIO son válidas.

## 5. Validación antes de habilitar

1. Verificar que la cuenta de servicio sólo accede a `photobook-private`.
2. Verificar que el bucket no permite acceso anónimo.
3. Confirmar que `PHOTOBOOK_PUBLIC_MEDIA_BASE_URL` resuelve al dominio de la aplicación por HTTPS.
4. Confirmar que Nginx y MinIO comparten únicamente la red interna `minio-proxy`.
5. Probar carga, lectura firmada y eliminación con una sesión de prueba.
6. No habilitar el módulo hasta que la migración PostgreSQL haya sido aplicada y validada con autorización explícita.

La configuración del repositorio sólo define el contrato y las variables. No se ha creado el bucket ni la cuenta de servicio en el MinIO real.
