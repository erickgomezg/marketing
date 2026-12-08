# Server Monitoring

## Alcance
El módulo consulta exclusivamente el host Docker donde corre AI Marketing Manager. No permite ejecutar comandos arbitrarios ni controla contenedores.

## Arquitectura
- El sidecar `server-monitor` lee métricas del host desde montajes de solo lectura de `/proc` y raíz del host. El volumen Photobook se monta explícitamente en `/host/photobook-storage`, también en solo lectura.
- El sidecar consulta únicamente endpoints GET predefinidos del Docker Engine API mediante el socket local y expone solo un JSON reducido en la red Docker interna `monitoring`.
- El backend consume `GET /metrics` por HTTP interno. El endpoint público `GET /api/server-monitor/metrics` requiere JWT válido y rol `Administrador`.
- El frontend actualiza la vista cada 15 segundos y usa Bootstrap 5 para estructura, tarjetas, tabla y responsive.

## Seguridad
- El socket Docker no se monta en el backend ni se expone a la red pública.
- El sidecar no publica puertos al host y solo atiende `GET /health` y `GET /metrics`.
- El sidecar ejecuta como usuario no privilegiado, filesystem raíz de solo lectura, sin capabilities y con `no-new-privileges`.
- Los montajes del host, el volumen Photobook y el socket Docker son de solo lectura. La API del sidecar no acepta rutas suministradas por el cliente.
- No se ejecutan consultas SQL ni se modifica el esquema de base de datos.

## Métricas
CPU del host por diferencia de contadores de `/proc/stat`; memoria desde `/proc/meminfo`; disco raíz desde `statfs` del rootfs; almacenamiento Photobook desde `statfs` del volumen dedicado y confirmación de montaje exacto en `/host/proc/1/mountinfo`; red desde `/proc/net/dev`; uptime desde `/proc/uptime`; estado/CPU/RAM de contenedores desde Docker Engine API. El disco Photobook informa montaje, dispositivo, filesystem, capacidad total, uso y espacio disponible. Si no se detecta el montaje, no se muestran métricas del disco raíz como sustituto.

## Despliegue
No requiere migraciones de base de datos ni nuevas variables secretas. Compose construye el sidecar desde `server-monitor/Dockerfile` y monta `${PHOTOBOOK_STORAGE_HOST_PATH:-/mnt/photobook-storage}` como solo lectura. `PHOTOBOOK_STORAGE_HOST_PATH` permite ajustar la ruta del host; su valor predeterminado corresponde al montaje de producción. El backend usa `SERVER_MONITOR_URL` con valor interno por defecto. El dashboard actualiza capacidad y estado del volumen cada 15 segundos; alerta visual a partir de 80 % y estado crítico a partir de 90 %.
