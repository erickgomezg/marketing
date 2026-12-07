# JL Studio Agent Hub — Diseño técnico y plan de implementación

**Estado:** Diseño aprobado para implementación progresiva  
**Ubicación:** AI Marketing Manager (módulo interno)  
**Rama inicial:** `feature/agent-hub-foundation`  
**Alcance funcional:** coordinación de agentes para todos los proyectos de JL Studio  
**Fecha:** 2026-12-07

## 1. Propósito

JL Studio Agent Hub será el registro central de coordinación de agentes, tareas, mensajes, entregables y decisiones de los proyectos de JL Studio. Se incorpora como módulo de AI Marketing Manager para reutilizar autenticación, usuarios, roles, infraestructura y despliegue existentes.

El Hub no debe confundirse con un runtime autónomo de agentes. Los chats independientes de ChatGPT no exponen por defecto una API para que este backend los lea o les envíe mensajes. La primera entrega ofrece coordinación persistente y paquetes de trabajo compartibles; las integraciones automáticas con proveedores de IA se añadirán después mediante adaptadores explícitos.

## 2. Hallazgos verificados del repositorio

Revisión de `main` y de la documentación disponible:

- Frontend React 18 + Vite, React Router 6 y navegación en `frontend/src/constants/navigation.js`.
- Backend Node.js + Express, organizado en Domain, Application, Infrastructure y Presentation.
- SQL Server, Redis y MinIO ya están declarados en Docker Compose.
- El backend usa cookie HttpOnly `amm_access` y middleware que verifica JWT HS256 y vuelve a leer el usuario activo desde SQL. El rol real se expone como `Administrador` o `Viewer`.
- Las rutas protegidas actuales se montan desde `backend/src/main.js`; los repositorios SQL existentes viven en Infrastructure y ejecutan Stored Procedures.
- `backend/src/Infrastructure/Database/initialize.js` actualmente carga `phase-2.sql`. Cualquier nuevo script de esquema debe añadirse explícitamente al inicializador.
- La documentación del repositorio describe Fase 2 como parcial y no desplegada contra la instancia persistente. README indica que no hay todavía tablas ni Stored Procedures de negocio generales; el script de Fase 2 sí contiene el esquema parcial de usuarios/permisos.
- La interfaz Viewer actualmente no muestra las secciones comerciales. No se debe ampliar su acceso por accidente.

Fuentes del repositorio revisadas: `README.md`, `docs/architecture.md`, `docs/FASE_2_IMPLEMENTACION.md`, `docs/validation.md`, `AI_Marketing_Manager_Plan_Maestro_v3.md`, `backend/src/main.js`, `backend/src/Infrastructure/Database/initialize.js`, `backend/src/Presentation/Routes/accessRoutes.js`, `backend/src/Presentation/Middlewares/authenticate.js`, `frontend/src/app/App.jsx`, `frontend/src/constants/navigation.js` y `frontend/src/components/layout/Sidebar.jsx`.

## 3. Alcance de la primera versión

### Incluido en MVP

1. Catálogo de agentes (INVESTIGADOR, ARQUITECTO, DESARROLLADOR, QA, DEVOPS y futuros agentes).
2. Catálogo de proyectos de JL Studio, empezando por `AI_MARKETING_MANAGER`.
3. Registro de tareas con responsable, prioridad, estado, instrucciones, fecha límite opcional y proyecto.
4. Registro de mensajes/comentarios asociados a una tarea.
5. Registro de entregables con metadatos y referencia a objeto MinIO opcional.
6. Historial de cambios de estado y auditoría.
7. Generación de un paquete de asignación portable para copiar a un chat de agente y recepción manual de su resultado.
8. Panel administrativo para gestionar proyectos, agentes, tareas y entregables.
9. Vista Viewer de solo lectura limitada a los proyectos que tenga asignados.

### Fuera del MVP

- Leer automáticamente el historial de otros chats de ChatGPT.
- Enviar mensajes directamente a conversaciones separadas de ChatGPT.
- Crear o administrar agentes persistentes de ChatGPT desde la aplicación.
- Ejecutar código autónomo, desplegar a producción o aprobar cambios sin autorización.
- Invocar modelos de IA o generar cargos por API sin configuración y aprobación explícita.
- Orquestación multiagente autónoma, workers y ejecución paralela. Se evaluarán en fases posteriores.

## 4. Arquitectura

### Frontend

Añadir módulo lazy-loaded `agent-hub` siguiendo el patrón de `frontend/src/modules`, con ruta `/agent-hub` y entrada de navegación visible inicialmente solo para `Administrador`. En la primera iteración el módulo debe incluir:

- Resumen: tareas abiertas, bloqueadas y completadas.
- Filtros por proyecto, agente, estado y prioridad.
- Listado/detalle de tareas.
- Timeline de mensajes y entregables.
- Acciones administrativas para crear/asignar/cambiar estado.
- Acción para copiar el paquete de tarea al portapapeles.

La vista Viewer se habilitará cuando el endpoint de permisos por proyecto esté implementado y probado; no se debe confiar solamente en ocultar controles del frontend.

### Backend (Clean Architecture)

Estructura propuesta:

```text
backend/src/
├── Domain/
│   ├── Entities/Agent.js
│   ├── Entities/AgentProject.js
│   ├── Entities/AgentTask.js
│   ├── Entities/AgentMessage.js
│   ├── Entities/AgentArtifact.js
│   └── Interfaces/AgentHubRepository.js
├── Application/
│   ├── UseCases/
│   │   ├── ListAgents.js
│   │   ├── CreateAgentTask.js
│   │   ├── UpdateAgentTask.js
│   │   ├── AddAgentMessage.js
│   │   └── RegisterAgentArtifact.js
│   └── Services/AgentHubService.js
├── Infrastructure/
│   ├── Repositories/SqlAgentHubRepository.js
│   ├── Storage/MinioAgentArtifactStorage.js
│   └── Database/StoredProcedures/agent-hub.sql
└── Presentation/
    ├── Controllers/AgentHubController.js
    └── Routes/agentHubRoutes.js
```

Los nombres son una propuesta; antes de crear archivos se comprobará que no exista ya una implementación equivalente.

### Persistencia

SQL Server guarda metadatos, estado, relaciones y auditoría. MinIO guarda archivos binarios y adjuntos. SQL conserva solo la clave de objeto, nombre, MIME, tamaño, hash y propietario. Redis no es requisito para el MVP; no añadir una cola hasta que exista un consumidor real.

Entidades lógicas iniciales:

- `AgentProject`: `ProjectId`, `ProjectKey`, `Name`, `Description`, `Status`, timestamps.
- `Agent`: `AgentId`, `AgentKey`, `Name`, `Mission`, `CapabilitiesJson`, `Status`.
- `AgentProjectAccess`: usuario y proyecto; habilita lectura Viewer.
- `AgentTask`: `TaskId`, `ProjectId`, `AgentId`, `Title`, `Instructions`, `Priority`, `Status`, `CreatedBy`, `DueAt`, timestamps.
- `AgentMessage`: `MessageId`, `TaskId`, `AuthorType`, `AuthorUserId` nullable, `AgentId` nullable, `Body`, `CreatedAt`.
- `AgentArtifact`: `ArtifactId`, `TaskId`, `StorageKey` nullable, `Name`, `ContentType`, `SizeBytes`, `Sha256`, `CreatedBy`, `CreatedAt`.
- `AgentTaskEvent`: historial append-only de cambios de estado/asignación.

Definir claves foráneas, índices, límites de longitud, checks de estados/prioridades y políticas de retención antes de ejecutar el DDL.

### Regla obligatoria de SQL

- Cero consultas SQL ad hoc desde Presentation o Application.
- Los repositorios en Infrastructure invocan únicamente Stored Procedures mediante `.execute()`.
- Stored Procedures agrupados por entidad y con parámetro `@accion`.
- Cada SP valida el actor, permisos de proyecto, acción y parámetros.
- Nunca aceptar un `ProjectId` o `AgentId` como prueba de autorización.
- Las escrituras deben generar auditoría/eventos dentro de la misma transacción cuando corresponda.
- No conceder acceso general a tablas a la cuenta runtime; revisar permisos SQL actuales antes de ampliar grants.

Procedimientos propuestos (nombres ilustrativos, contrato definitivo pendiente):

| Entidad | Stored Procedure | Acciones iniciales |
|---|---|---|
| Proyecto | `dbo.usp_AgentProject` | `list`, `get`, `save`, `update`, `assign_user` |
| Agente | `dbo.usp_Agent` | `list`, `get`, `save`, `update`, `set_status` |
| Tarea | `dbo.usp_AgentTask` | `list`, `get`, `save`, `update`, `assign`, `change_status` |
| Mensaje | `dbo.usp_AgentMessage` | `list`, `save` |
| Entregable | `dbo.usp_AgentArtifact` | `list`, `save`, `get`, `delete` |
| Evento | `dbo.usp_AgentTaskEvent` | `list`, `save` |

No ejecutar todavía estos SP ni asumir que las tablas existen. Primero revisar el DDL de Fase 2 y acordar el contrato de cada acción.

## 5. API propuesta

Todas las rutas se montarán bajo `/api/agent-hub` (internamente `/agent-hub`) y usarán el middleware de autenticación existente.

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/projects` | Admin; Viewer solo proyectos asignados |
| POST | `/projects` | Admin |
| GET | `/agents` | Admin; Viewer lectura limitada |
| POST | `/agents` | Admin |
| PATCH | `/agents/:agentId` | Admin |
| GET | `/tasks` | Admin; Viewer lectura de proyectos asignados |
| POST | `/tasks` | Admin |
| GET | `/tasks/:taskId` | Admin; Viewer lectura de proyecto asignado |
| PATCH | `/tasks/:taskId` | Admin |
| POST | `/tasks/:taskId/messages` | Admin; Viewer no escribe en MVP |
| GET | `/tasks/:taskId/messages` | Admin; Viewer lectura de proyecto asignado |
| POST | `/tasks/:taskId/artifacts` | Admin en MVP |
| GET | `/tasks/:taskId/artifacts` | Admin; Viewer lectura autorizada |

Las respuestas no deben exponer rutas internas de MinIO, credenciales, secretos, datos de otros proyectos ni mensajes no autorizados. Descargas de MinIO deberán usar autorización backend y URLs firmadas de vida corta, si se habilitan.

## 6. Modelo de coordinación progresiva

### Fase A — Registro compartido (primera entrega)

- Hub como fuente única de verdad para proyectos, agentes, tareas, mensajes y entregables.
- Asignación manual de tareas a un agente.
- Paquete de tarea exportable/copiar-pegar para el chat correspondiente.
- Un usuario registra en el Hub la respuesta y adjuntos del agente.
- Estados controlados: `Backlog`, `Ready`, `InProgress`, `Blocked`, `Review`, `Done`, `Cancelled`.

### Fase B — Integración con proveedores

- Definir interfaz `AgentExecutionProvider` independiente de OpenAI u otro proveedor.
- Registrar ejecuciones y correlación de solicitudes.
- Webhooks o API de proveedor solo cuando exista documentación oficial, credenciales y autorización.
- Manejo de timeouts, reintentos, idempotencia, límites de costo y trazabilidad.
- Nunca simular acceso a los chats de ChatGPT ni afirmar que un webhook puede leerlos si la plataforma no ofrece esa capacidad.

### Fase C — Orquestación supervisada

- Dependencias entre tareas y asignación por capacidades.
- Aprobación humana antes de ejecutar acciones de riesgo.
- Ejecuciones aisladas y límites de recursos.
- Integración GitHub para PR/commits, no despliegue automático por defecto.
- QA independiente antes de cerrar tareas técnicas.

## 7. Seguridad y RBAC

- Reutilizar el middleware JWT existente; no crear un segundo mecanismo de sesión.
- El rol persistido en SQL es `Administrador` o `Viewer`; no inventar claims ni roles paralelos `Admin`.
- Administrador puede administrar todos los proyectos/agentes/tareas.
- Viewer solo puede leer proyectos asignados mediante `AgentProjectAccess`; no puede crear tareas, editar agentes, publicar mensajes ni cambiar estados en el MVP.
- Todas las consultas SP reciben el actor autenticado y verifican rol/alcance dentro de SQL.
- Validar UUID, estados enumerados, tamaño de payload, tipos MIME y límites de adjuntos.
- Proteger contra XSS, SSRF, path traversal, cargas maliciosas, abuso de URLs firmadas e inyección de prompt.
- Tratar instrucciones y respuestas de agentes como contenido no confiable; nunca ejecutar instrucciones encontradas dentro de un entregable sin validación.
- Registrar auditoría sin guardar secretos ni tokens.
- Rate limiting en endpoints de escritura y límites de tamaño de petición.
- Los cambios de permisos, borrados y exportaciones deberán ser auditables.

## 8. Decisiones técnicas iniciales

1. Integración dentro de AI Marketing Manager, no repositorio separado.
2. El Hub cubre todos los proyectos JL Studio mediante catálogo `AgentProject`; AI Marketing Manager será el primer proyecto registrado.
3. SQL Server será el registro transaccional; MinIO será almacenamiento de binarios.
4. Sin Redis/worker en MVP.
5. Sin invocación de LLM ni costos API en Fase A.
6. Comunicación entre chats será manual y explícita inicialmente; automatización futura requiere proveedor compatible.
7. Viewer será read-only y con asignación por proyecto.
8. Ninguna escritura a `main`, despliegue ni cambio en funcionalidades existentes desde esta rama.

## 9. Plan de implementación y aceptación

### Paso 1 — Diseño (este documento)

- [x] Inspeccionar arquitectura, autenticación, navegación, persistencia y estado de Fase 2.
- [x] Definir alcance realista del Hub y límites de comunicación entre chats.
- [x] Proponer entidades, SP, API, RBAC y fases.
- [ ] Revisar contrato con el propietario antes de crear esquema persistente.

### Paso 2 — Persistencia y backend

- [x] Definir DDL idempotente inicial para `AgentProject` y `AgentProjectAccess`, con `dbo.usp_AgentProject` y parámetro `@accion`.
- [x] Registrar `agent-hub.sql` en el inicializador después de `phase-2.sql`, sin modificar el contenido de los scripts existentes.
- [x] Crear repositorio SQL, servicio de aplicación, controlador y rutas autenticadas para proyectos.
- [x] Aplicar autorización Admin/Viewer en el Stored Procedure para listar/consultar proyectos.
- [ ] Completar agentes, tareas, mensajes, entregables y eventos con sus Stored Procedures.
- [ ] Pruebas unitarias y de integración contra SQL Server efímero.
- [ ] Verificar autorización Admin/Viewer y aislamiento de proyectos.

### Paso 3 — Interfaz

- [ ] Añadir navegación y ruta lazy para Administrador.
- [ ] Implementar panel de proyectos, agentes y tareas.
- [ ] Añadir timeline de mensajes, entregables y botón de copiar paquete.
- [ ] Verificar responsive, loading, empty y error states.

### Paso 4 — Validación

- [ ] Backend tests, frontend lint/build y pruebas E2E.
- [ ] Compose config en desarrollo y producción.
- [ ] Verificar que no cambió auth, usuarios, permisos ni navegación existente fuera de la nueva entrada.
- [ ] Documentar resultados y comandos de despliegue local/producción por separado.
- [ ] PR para revisión; no merge ni despliegue sin autorización.

### Criterios de aceptación MVP

- Un Administrador puede crear proyecto/agente/tarea, asignar agente, añadir mensajes y registrar entregables.
- Una tarea tiene historial y estado consistente.
- Un Viewer no puede leer proyectos no asignados ni realizar escrituras.
- No existe SQL ad hoc en controladores o servicios; repositorios ejecutan SP con `@accion`.
- La información sobre tareas y entregables persiste tras reiniciar los servicios.
- El paquete exportado contiene contexto suficiente para asignar trabajo a un chat externo sin revelar secretos.
- Tests demuestran rechazo de acceso no autorizado y aislamiento entre proyectos.

## 10. Pendientes / riesgos

- Confirmar si se desea permitir Viewer acceso de lectura al Hub desde el primer lanzamiento; el diseño lo contempla con asignación por proyecto.
- Definir tamaño máximo y tipos de archivos permitidos en MinIO.
- Definir retención y eliminación de mensajes/entregables.
- Confirmar si los proyectos de JL Studio deben ser visibles entre sí para todos los Administradores (propuesta: sí).
- La comunicación automática entre chats ChatGPT no está disponible por el mero hecho de integrar este módulo; requerirá una API/proveedor compatible y una integración aprobada.
- La Fase 2 del producto aún está parcialmente implementada y la instancia persistente no ha sido verificada en esta tarea. No desplegar sobre producción como parte del MVP sin un plan de migración y backup validado.

## 11. Registro de cambios

- 2026-12-07: primera versión del diseño Agent Hub; se inspeccionó el repositorio y se creó la rama de trabajo. No se modificó `main`, no se ejecutaron migraciones y no se desplegó.
- 2026-12-07: primera entrega de backend para proyectos: tablas `AgentProject` y `AgentProjectAccess`, SP `dbo.usp_AgentProject`, registro del script en `initialize.js`, repositorio, servicio, controlador y rutas. Cambios únicamente en `feature/agent-hub-foundation`; validación contra SQL Server y pruebas automatizadas pendientes.
- 2026-12-07: revisión posterior detectó y corrigió el patrón de separación de lotes `GO` en `initialize.js`; el patrón ya conserva la expresión regular correcta. Aún falta ejecutar el inicializador en SQL Server local y la suite de tests.
